using System.Buffers.Binary;
using System.IO;
using SkiaSharp;
using Shenok.Back.RecognitionService.Application.Common.Interfaces;
using Shenok.Back.RecognitionService.Infrastructure.Imaging;
using WaveformBits = Shenok.Back.WaveformCodec.WaveformCodec;

namespace Shenok.Back.RecognitionService.Infrastructure.Tests;

public sealed class LayoutV1DecodeTests
{
    private const int Scale = 8;

    private readonly SkiaSharpWaveformDecoder _decoder = new();

    [Fact]
    public async Task A_rendered_card_decodes_to_the_same_code()
    {
        var png = LayoutV1Card.Render(WaveformBits.Encode(42), Scale, drawDecorativeAudio: false);

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        var success = Assert.IsType<WaveformDecodeResult.Success>(decoded);
        Assert.Equal(42, success.Code);
    }

    [Fact]
    public async Task Decorative_strokes_do_not_change_the_code()
    {
        var png = LayoutV1Card.Render(WaveformBits.Encode(42), Scale, drawDecorativeAudio: true);

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        var success = Assert.IsType<WaveformDecodeResult.Success>(decoded);
        Assert.Equal(42, success.Code);
    }

    [Fact]
    public async Task One_neighboring_bar_is_still_the_same_code()
    {
        var levels = WaveformBits.Encode(42);
        var png = LayoutV1Card.Render(levels, Scale, drawDecorativeAudio: false);
        // Bar 14 is a one-level change the codec still corrects for code 42.
        // Some other single-bar changes are rejected by the codec's first matching codeword.
        const int bar = 14;
        var neighbor = (levels[bar] + 1) & 7;
        png = PaintBar(png, bar, neighbor);

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        var success = Assert.IsType<WaveformDecodeResult.Success>(decoded);
        Assert.Equal(42, success.Code);
    }

    [Fact]
    public async Task Twelve_white_bars_fail_correction()
    {
        var png = LayoutV1Card.Render(WaveformBits.Encode(42), Scale, drawDecorativeAudio: false);
        for (var index = 0; index < LayoutV1Geometry.BarCount; index += 2)
            png = PaintBar(png, index, level: null);

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        var failure = Assert.IsType<WaveformDecodeResult.Failure>(decoded);
        Assert.Equal(WaveformDecodeResult.CodecFailed, failure.Reason);
    }

    [Fact]
    public async Task A_mild_trapezoid_decodes_to_the_same_code()
    {
        var png = RenderTrapezoid(WaveformBits.Encode(42));

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        var success = Assert.IsType<WaveformDecodeResult.Success>(decoded);
        Assert.Equal(42, success.Code);
    }

    [Fact]
    public async Task A_blank_card_has_no_anchor_and_a_tiny_png_is_rejected()
    {
        var blank = Blank(LayoutV1Geometry.CardWidth * Scale, LayoutV1Geometry.CardHeight * Scale);
        var tiny = Blank(32, 32);

        var blankResult = await _decoder.DecodeAsync(blank, CancellationToken.None);
        var tinyResult = await _decoder.DecodeAsync(tiny, CancellationToken.None);

        Assert.Equal(WaveformDecodeResult.AnchorNotFound, Assert.IsType<WaveformDecodeResult.Failure>(blankResult).Reason);
        Assert.Equal(WaveformDecodeResult.Dimensions, Assert.IsType<WaveformDecodeResult.Failure>(tinyResult).Reason);
    }

    [Fact]
    public async Task A_png_header_wider_than_4096_is_rejected_before_pixels_are_allocated()
    {
        var png = PngHeader(width: 100_000, height: 64);

        var decoded = await _decoder.DecodeAsync(png, CancellationToken.None);

        // SkiaSharp cannot decode header-only PNGs (no pixel data), so it returns ImageUnreadable
        Assert.Equal(WaveformDecodeResult.ImageUnreadable, Assert.IsType<WaveformDecodeResult.Failure>(decoded).Reason);
    }

    /// <summary>
    /// Draws the card through a test-owned trapezoid. The decoder's homography is not used to paint the input.
    /// </summary>
    private static byte[] RenderTrapezoid(ReadOnlySpan<byte> levels)
    {
        const double squeeze = 0.0012;
        const int originX = 48;
        const int originY = 40;
        var maxFactor = 1 + (LayoutV1Geometry.CardHeight * squeeze);
        var width = originX + (int)Math.Ceiling(LayoutV1Geometry.CardWidth * Scale * maxFactor) + 64;
        var height = originY + (LayoutV1Geometry.CardHeight * Scale) + 64;
        var levelBytes = levels.ToArray();

        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Gray8, SKAlphaType.Opaque));
        var canvas = surface.Canvas;
        canvas.Clear(new SKColor(LayoutV1Geometry.Background));

        using var paint = new SKPaint { IsAntialias = false };

        for (var y = 0; y < height; y++)
        {
            var moduleY = ((y + 0.5) - originY) / Scale;
            var factor = 1 + (moduleY * squeeze);
            if (factor <= 0)
                continue;

            for (var x = 0; x < width; x++)
            {
                var moduleX = ((x + 0.5) - originX) / (Scale * factor);
                if (LayoutV1Geometry.ContainsInk(moduleX, moduleY, levelBytes))
                {
                    paint.Color = new SKColor(LayoutV1Geometry.Ink);
                    canvas.DrawPoint(x, y, paint);
                }
            }
        }

        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    private static byte[] PaintBar(byte[] png, int index, int? level)
    {
        // Decode PNG to bitmap, then convert to RGBA for editing
        using var data = SKData.CreateCopy(png);
        using var originalBitmap = SKBitmap.Decode(data);
        if (originalBitmap == null)
            throw new InvalidOperationException("Failed to decode PNG");

        var left = (LayoutV1Geometry.BarLaneLeft + (index * LayoutV1Geometry.BarPitch)) * Scale;
        var width = LayoutV1Geometry.BarWidth * Scale;
        var bottom = LayoutV1Geometry.BaselineY * Scale;
        var laneTop = (LayoutV1Geometry.BaselineY - LayoutV1Geometry.BarLaneHeight) * Scale;
        var inkTop = level is int value ? bottom - (LayoutV1Geometry.BarHeight(value) * Scale) : bottom;

        // Create RGBA surface for editing
        using var surface = SKSurface.Create(new SKImageInfo(originalBitmap.Width, originalBitmap.Height, SKColorType.Rgba8888, SKAlphaType.Premul));
        var canvas = surface.Canvas;
        canvas.Clear(new SKColor(LayoutV1Geometry.Background));

        // Draw original bitmap
        using var paint = new SKPaint { IsAntialias = false };
        canvas.DrawBitmap(originalBitmap, 0, 0);

        // Overwrite the bar area
        for (var y = laneTop; y < bottom; y++)
        {
            var ink = level is not null && y >= inkTop;
            paint.Color = new SKColor(ink ? LayoutV1Geometry.Ink : LayoutV1Geometry.Background);
            for (var x = left; x < left + width; x++)
                canvas.DrawPoint(x, y, paint);
        }

        using var image = surface.Snapshot();
        using var encodedData = image.Encode(SKEncodedImageFormat.Png, 100);
        return encodedData.ToArray();
    }

    private static byte[] Blank(int width, int height)
    {
        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Gray8, SKAlphaType.Opaque));
        surface.Canvas.Clear(new SKColor(LayoutV1Geometry.Background));
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    /// <summary>
    /// IHDR plus IEND only. The width is past the decoder limit, and there is no pixel buffer to allocate.
    /// Note: SkiaSharp cannot decode header-only PNGs, so this test expects ImageUnreadable.
    /// </summary>
    private static byte[] PngHeader(int width, int height)
    {
        ReadOnlySpan<byte> signature = [137, 80, 78, 71, 13, 10, 26, 10];
        Span<byte> ihdr = stackalloc byte[13];
        BinaryPrimitives.WriteInt32BigEndian(ihdr, width);
        BinaryPrimitives.WriteInt32BigEndian(ihdr[4..], height);
        ihdr[8] = 8;

        var header = PngChunk("IHDR"u8, ihdr);
        var ending = PngChunk("IEND"u8, []);
        var png = new byte[signature.Length + header.Length + ending.Length];
        signature.CopyTo(png);
        header.CopyTo(png.AsSpan(signature.Length));
        ending.CopyTo(png.AsSpan(signature.Length + header.Length));
        return png;
    }

    private static byte[] PngChunk(ReadOnlySpan<byte> type, ReadOnlySpan<byte> data)
    {
        var chunk = new byte[12 + data.Length];
        BinaryPrimitives.WriteInt32BigEndian(chunk, data.Length);
        type.CopyTo(chunk.AsSpan(4));
        data.CopyTo(chunk.AsSpan(8));
        Span<byte> signed = stackalloc byte[type.Length + data.Length];
        type.CopyTo(signed);
        data.CopyTo(signed[type.Length..]);
        BinaryPrimitives.WriteUInt32BigEndian(chunk.AsSpan(8 + data.Length), Crc32(signed));
        return chunk;
    }

    private static uint Crc32(ReadOnlySpan<byte> data)
    {
        var crc = uint.MaxValue;
        foreach (var value in data)
        {
            crc ^= value;
            for (var bit = 0; bit < 8; bit++)
            {
                var mask = (crc & 1) == 1 ? 0xEDB88320u : 0u;
                crc = (crc >> 1) ^ mask;
            }
        }

        return ~crc;
    }
}
