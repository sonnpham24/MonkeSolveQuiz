$code = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class MonkeClickWorker
{
    private const uint InputMouse = 0;
    private const uint MouseEventLeftDown = 0x0002;
    private const uint MouseEventLeftUp = 0x0004;

    private static readonly object Gate = new object();
    private static CancellationTokenSource _cts;
    private static Thread _thread;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint period);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint period);

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT
    {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT
    {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT
    {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT
    {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    private static INPUT CreateLeftInput(uint flags)
    {
        INPUT input = new INPUT();
        input.type = InputMouse;
        input.U.mi.dwFlags = flags;
        return input;
    }

    private static void SendLeftClick(bool isDouble, bool isFixed, int x, int y)
    {
        if (isFixed)
        {
            SetCursorPos(x, y);
        }

        int count = isDouble ? 2 : 1;
        INPUT[] inputs = new INPUT[count * 2];
        for (int i = 0; i < count; i++)
        {
            inputs[i * 2] = CreateLeftInput(MouseEventLeftDown);
            inputs[i * 2 + 1] = CreateLeftInput(MouseEventLeftUp);
        }

        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        if (sent != inputs.Length)
        {
            throw new InvalidOperationException("SendInput failed (" + Marshal.GetLastWin32Error() + ")");
        }
    }

    public static void StopLoop()
    {
        Thread toJoin = null;
        CancellationTokenSource oldCts = null;
        lock (Gate)
        {
            if (_cts != null)
            {
                _cts.Cancel();
                oldCts = _cts;
                _cts = null;
            }
            toJoin = _thread;
            _thread = null;
        }
        if (toJoin != null && toJoin.IsAlive)
        {
            toJoin.Join(500);
        }
        if (oldCts != null)
        {
            oldCts.Dispose();
        }
    }

    public static void StartLoop(int intervalMs, bool isDouble, long repeatCount, bool isFixed, int x, int y)
    {
        StopLoop();
        CancellationTokenSource cts = new CancellationTokenSource();
        CancellationToken token = cts.Token;
        Thread t = new Thread(() =>
        {
            Stopwatch sw = Stopwatch.StartNew();
            long clicks = 0;
            long lastEmitMs = 0;
            long nextDeadlineMs = 0;
            bool timerBoosted = false;

            try
            {
                if (intervalMs <= 20)
                {
                    timerBoosted = timeBeginPeriod(1) == 0;
                }

                while (!token.IsCancellationRequested)
                {
                    SendLeftClick(isDouble, isFixed, x, y);
                    clicks++;
                    nextDeadlineMs += intervalMs;

                    long nowMs = sw.ElapsedMilliseconds;
                    if (nowMs - lastEmitMs >= 50)
                    {
                        Console.WriteLine("COUNT " + clicks);
                        Console.Out.Flush();
                        lastEmitMs = nowMs;
                    }

                    if (repeatCount > 0 && clicks >= repeatCount)
                    {
                        break;
                    }

                    int remaining = (int)(nextDeadlineMs - sw.ElapsedMilliseconds);
                    if (remaining > 0)
                    {
                        token.WaitHandle.WaitOne(remaining);
                    }
                    else if (remaining < -intervalMs * 2)
                    {
                        nextDeadlineMs = sw.ElapsedMilliseconds;
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("ERR " + ex.Message);
                Console.Out.Flush();
            }
            finally
            {
                if (timerBoosted)
                {
                    timeEndPeriod(1);
                }
                Console.WriteLine("DONE " + clicks);
                Console.Out.Flush();
            }
        });
        t.IsBackground = true;
        lock (Gate)
        {
            _cts = cts;
            _thread = t;
        }
        t.Start();
    }

    public static void Run()
    {
        try
        {
            // Per-monitor DPI awareness V2 so SetCursorPos matches physical screen coordinates.
            SetProcessDpiAwarenessContext(new IntPtr(-4));
        }
        catch { }

        Console.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.Length == 0) continue;

            if (line == "QUIT")
            {
                StopLoop();
                break;
            }
            if (line == "STOP")
            {
                StopLoop();
                continue;
            }
            if (line.StartsWith("START "))
            {
                string[] p = line.Split(' ');
                if (p.Length >= 7)
                {
                    int intervalMs = int.Parse(p[1]);
                    bool isDouble = p[2] == "1";
                    long repeatCount = long.Parse(p[3]);
                    bool isFixed = p[4] == "1";
                    int x = int.Parse(p[5]);
                    int y = int.Parse(p[6]);
                    StartLoop(intervalMs, isDouble, repeatCount, isFixed, x, y);
                }
            }
        }
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp
[MonkeClickWorker]::Run()
