using Shenok.Back.RecognitionService.Application.Common.Interfaces;
using WaveformBits = Shenok.Back.WaveformCodec.WaveformCodec;
using SkiaSharp;
using System.IO;

namespace Shenok.Back.RecognitionService.Infrastructure.Imaging;

/// <summary>
/// Reads a camera image down to a waveform code. It samples the 24 bar centerlines.
/// It does not allocate a second warped card.
/// </summary>
public sealed class SkiaSharpWaveformDecoder : IWaveformDecoder
{
    private const int MinSide = 64;
    private const int MaxSide = 4096;
    private const int WorkingLongSide = 1200;
    private const int SamplesPerBar = 128;

    public ValueTask<WaveformDecodeResult> DecodeAsync(ReadOnlyMemory<byte> image, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return new ValueTask<WaveformDecodeResult>(Decode(image.Span, cancellationToken));
    }

    private static WaveformDecodeResult Decode(ReadOnlySpan<byte> bytes, CancellationToken cancellationToken)
    {
        SKBitmap? bitmap = null;
        try
        {
            // Decode bitmap directly - convert span to array for SKBitmap.Decode
            var byteArray = bytes.ToArray();
            bitmap = SKBitmap.Decode(byteArray);
            if (bitmap == null || bitmap.Width == 0 || bitmap.Height == 0)
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.ImageUnreadable);

            if (!IsLegalSize(bitmap.Width, bitmap.Height))
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.Dimensions);

            // Convert to luminance (handles different color types)
            var luminance = Luminance(bitmap);

            // Create working copy (downsample if needed)
            var working = WorkingCopy(luminance, bitmap.Width, bitmap.Height, out var workingWidth, out var workingHeight);
            var binary = Threshold(working);

            cancellationToken.ThrowIfCancellationRequested();
            if (!AnchorLocator.TryFind(
                    binary,
                    workingWidth,
                    workingHeight,
                    luminance,
                    bitmap.Width,
                    bitmap.Height,
                    cancellationToken,
                    out var topLeft,
                    out var topRight,
                    out var bottomRight,
                    out var bottomLeft))
            {
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.AnchorNotFound);
            }

            if (!Homography.TrySolve(topLeft, topRight, bottomRight, bottomLeft, out var homography))
                return new WaveformDecodeResult.Failure(WaveformDecodeResult.AnchorNotFound);

            Span<byte> bars = stackalloc byte[WaveformBits.BarCount];
            for (var index = 0; index < bars.Length; index++)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (!TryReadBar(luminance, bitmap.Width, bitmap.Height, homography, index, out var level))
                    return new WaveformDecodeResult.Failure(WaveformDecodeResult.AnchorNotFound);

                bars[index] = level;
            }

            return WaveformBits.TryDecode(bars, out var code)
                ? new WaveformDecodeResult.Success((long)code)
                : new WaveformDecodeResult.Failure(WaveformDecodeResult.CodecFailed);
        }
        catch (Exception exception) when (IsUnreadable(exception))
        {
            return new WaveformDecodeResult.Failure(WaveformDecodeResult.ImageUnreadable);
        }
        finally
        {
            bitmap?.Dispose();
        }
    }

    private static bool IsLegalSize(int width, int height) =>
        width is >= MinSide and <= MaxSide && height is >= MinSide and <= MaxSide;

    private static bool IsUnreadable(Exception exception) =>
        exception is ArgumentException
            or NotSupportedException
            or InvalidOperationException;

    private static bool TryReadBar(
        ReadOnlySpan<byte> luminance,
        int width,
        int height,
        Homography homography,
        int index,
        out byte level)
    {
        level = 0;
        var outside = 0;
        var ink = 0;
        var x = LayoutV1Geometry.BarCenterX(index);
        for (var sample = 0; sample < SamplesPerBar; sample++)
        {
            var y = LayoutV1Geometry.BaselineY - ((sample + 0.5) * 0.25);
            var (pixelX, pixelY) = homography.Map(x, y);
            if (double.IsNaN(pixelX) || double.IsNaN(pixelY) || pixelX < 0 || pixelY < 0 || pixelX >= width || pixelY >= height)
            {
                outside++;
                continue;
            }

            if (Sample(luminance, width, height, pixelX, pixelY) < LayoutV1Geometry.InkThreshold)
                ink++;
        }

        if (outside > SamplesPerBar / 4)
            return false;

        var modules = ink * 0.25;
        var nearest = 4;
        var bestDistance = double.MaxValue;
        for (var candidate = 4; candidate <= LayoutV1Geometry.BarLaneHeight; candidate += 4)
        {
            var distance = Math.Abs(modules - candidate);
            if (distance < bestDistance)
            {
                bestDistance = distance;
                nearest = candidate;
            }
        }

        level = (byte)((nearest / 4) - 1);
        return true;
    }

    private static byte Sample(ReadOnlySpan<byte> luminance, int width, int height, double x, double y)
    {
        var x0 = (int)Math.Floor(x);
        var y0 = (int)Math.Floor(y);
        var x1 = Math.Min(x0 + 1, width - 1);
        var y1 = Math.Min(y0 + 1, height - 1);
        x0 = Math.Clamp(x0, 0, width - 1);
        y0 = Math.Clamp(y0, 0, height - 1);
        var tx = x - Math.Floor(x);
        var ty = y - Math.Floor(y);
        var top = (luminance[(y0 * width) + x0] * (1 - tx)) + (luminance[(y0 * width) + x1] * tx);
        var bottom = (luminance[(y1 * width) + x0] * (1 - tx)) + (luminance[(y1 * width) + x1] * tx);
        return (byte)Math.Clamp((int)Math.Round((top * (1 - ty)) + (bottom * ty)), 0, 255);
    }

    private static byte[] Luminance(SKBitmap bitmap)
    {
        var buffer = new byte[bitmap.Width * bitmap.Height];
        var pixels = bitmap.Pixels; // SKColor[]

        // SKBitmap.Pixels returns SKColor[] in newer SkiaSharp versions
        for (var y = 0; y < bitmap.Height; y++)
        {
            var offset = y * bitmap.Width;
            for (var x = 0; x < bitmap.Width; x++)
            {
                var pixel = pixels[offset + x];
                // SKColor has R, G, B, A properties (0-255)
                var r = pixel.Red;
                var g = pixel.Green;
                var b = pixel.Blue;
                // Luminance: 0.299*R + 0.587*G + 0.114*B
                buffer[offset + x] = (byte)Math.Clamp(
                    (int)Math.Round((0.299 * r) + (0.587 * g) + (0.114 * b)),
                    0, 255);
            }
        }
        return buffer;
    }

    private static byte[] WorkingCopy(byte[] source, int width, int height, out int workingWidth, out int workingHeight)
    {
        var longSide = Math.Max(width, height);
        if (longSide <= WorkingLongSide)
        {
            workingWidth = width;
            workingHeight = height;
            return source;
        }

        var factor = WorkingLongSide / (double)longSide;
        workingWidth = Math.Max(1, (int)Math.Round(width * factor));
        workingHeight = Math.Max(1, (int)Math.Round(height * factor));
        var destination = new byte[workingWidth * workingHeight];
        for (var y = 0; y < workingHeight; y++)
        {
            var y0 = y * height / workingHeight;
            var y1 = Math.Max(y0 + 1, (y + 1) * height / workingHeight);
            for (var x = 0; x < workingWidth; x++)
            {
                var x0 = x * width / workingWidth;
                var x1 = Math.Max(x0 + 1, (x + 1) * width / workingWidth);
                long sum = 0;
                var count = 0;
                for (var yy = y0; yy < y1; yy++)
                {
                    var row = yy * width;
                    for (var xx = x0; xx < x1; xx++)
                    {
                        sum += source[row + xx];
                        count++;
                    }
                }

                destination[(y * workingWidth) + x] = (byte)(sum / count);
            }
        }

        return destination;
    }

    private static byte[] Threshold(ReadOnlySpan<byte> luminance)
    {
        var binary = new byte[luminance.Length];
        for (var index = 0; index < luminance.Length; index++)
            binary[index] = luminance[index] < LayoutV1Geometry.InkThreshold ? (byte)1 : (byte)0;

        return binary;
    }
}
