Add-Type -AssemblyName System.Drawing

$code = @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class MonkeCaptureWorker
{
    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    private static ImageCodecInfo _jpgCodec;
    private static EncoderParameters _jpgParams;

    private static void EnsureInit()
    {
        if (_jpgCodec != null) return;
        foreach (ImageCodecInfo codec in ImageCodecInfo.GetImageEncoders())
        {
            if (codec.MimeType == "image/jpeg")
            {
                _jpgCodec = codec;
                break;
            }
        }
        _jpgParams = new EncoderParameters(1);
        _jpgParams.Param[0] = new EncoderParameter(Encoder.Quality, 85L);
    }

    public static string CaptureJpegBase64(int sx, int sy, int sw, int sh, int maxEdge)
    {
        EnsureInit();
        int width = Math.Max(1, sw);
        int height = Math.Max(1, sh);

        using (Bitmap bmp = new Bitmap(width, height, PixelFormat.Format24bppRgb))
        {
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.CopyFromScreen(sx, sy, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
            }

            Bitmap output = bmp;
            bool resized = false;
            if (maxEdge > 0 && (width > maxEdge || height > maxEdge))
            {
                double ratio = Math.Min((double)maxEdge / width, (double)maxEdge / height);
                int nw = Math.Max(1, (int)Math.Round(width * ratio));
                int nh = Math.Max(1, (int)Math.Round(height * ratio));
                output = new Bitmap(nw, nh, PixelFormat.Format24bppRgb);
                resized = true;
                using (Graphics g2 = Graphics.FromImage(output))
                {
                    g2.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g2.SmoothingMode = SmoothingMode.HighQuality;
                    g2.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g2.DrawImage(bmp, 0, 0, nw, nh);
                }
            }

            try
            {
                using (MemoryStream ms = new MemoryStream())
                {
                    if (_jpgCodec != null)
                    {
                        output.Save(ms, _jpgCodec, _jpgParams);
                    }
                    else
                    {
                        output.Save(ms, ImageFormat.Jpeg);
                    }
                    return Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length);
                }
            }
            finally
            {
                if (resized)
                {
                    output.Dispose();
                }
            }
        }
    }

    public static void Run()
    {
        try
        {
            // Per-monitor DPI awareness V2 so CopyFromScreen uses exact physical screen pixels.
            SetProcessDpiAwarenessContext(new IntPtr(-4));
        }
        catch { }

        EnsureInit();
        Console.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.Length == 0) continue;
            if (line == "QUIT") break;

            if (line.StartsWith("CAP "))
            {
                string[] p = line.Split(' ');
                if (p.Length >= 7)
                {
                    string seq = p[1];
                    try
                    {
                        int sx = int.Parse(p[2]);
                        int sy = int.Parse(p[3]);
                        int sw = int.Parse(p[4]);
                        int sh = int.Parse(p[5]);
                        int maxEdge = int.Parse(p[6]);
                        string b64 = CaptureJpegBase64(sx, sy, sw, sh, maxEdge);
                        Console.WriteLine("IMG " + seq + " " + b64);
                    }
                    catch (Exception ex)
                    {
                        string msg = (ex.Message ?? "Capture error").Replace('\r', ' ').Replace('\n', ' ');
                        Console.WriteLine("ERR " + seq + " " + msg);
                    }
                    Console.Out.Flush();
                }
            }
        }
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies System.Drawing
[MonkeCaptureWorker]::Run()

