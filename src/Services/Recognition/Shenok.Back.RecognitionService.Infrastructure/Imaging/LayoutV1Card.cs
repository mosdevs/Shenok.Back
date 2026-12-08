using SkiaSharp;

namespace Shenok.Back.RecognitionService.Infrastructure.Imaging;

/// <summary>
/// Renders a layout version 1 card. Tests use this. The decoder does not.
/// </summary>
internal static class LayoutV1Card
{
    public static byte[] Render(ReadOnlySpan<byte> levels, int pixelsPerModule, bool drawDecorativeAudio)
    {
        if (levels.Length != LayoutV1Geometry.BarCount)
            throw new ArgumentException("Layout version 1 needs 24 bar levels.", nameof(levels));
        if (pixelsPerModule < 1)
            throw new ArgumentOutOfRangeException(nameof(pixelsPerModule));

        foreach (var level in levels)
        {
            if (level > 7)
                throw new ArgumentOutOfRangeException(nameof(levels), "A bar level is 0 through 7.");
        }

        var width = LayoutV1Geometry.CardWidth * pixelsPerModule;
        var height = LayoutV1Geometry.CardHeight * pixelsPerModule;
        var levelBytes = levels.ToArray();

        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul));
        var canvas = surface.Canvas;
        canvas.Clear(new SKColor(LayoutV1Geometry.Background));

        using var paint = new SKPaint { IsAntialias = false };

        for (var y = 0; y < height; y++)
        {
            var moduleY = (y + 0.5) / pixelsPerModule;
            for (var x = 0; x < width; x++)
            {
                var moduleX = (x + 0.5) / pixelsPerModule;
                byte color;

                if (drawDecorativeAudio && IsDecoration(moduleX, moduleY))
                    color = LayoutV1Geometry.Decorative;
                else if (LayoutV1Geometry.ContainsInk(moduleX, moduleY, levelBytes))
                    color = LayoutV1Geometry.Ink;
                else
                    color = LayoutV1Geometry.Background;

                paint.Color = new SKColor(color, color, color, 255);
                canvas.DrawPoint(x, y, paint);
            }
        }

        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }

    /// <summary>
    /// Mid-gray strokes behind the bars. Luminance 180 is above the ink threshold, so the decoder ignores them.
    /// </summary>
    private static bool IsDecoration(double x, double y)
    {
        if (x < LayoutV1Geometry.BarLaneLeft || y < 8 || y >= LayoutV1Geometry.BaselineY)
            return false;

        var band = (int)Math.Floor(y);
        return band % 6 == 2;
    }
}
