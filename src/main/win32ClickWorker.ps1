$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms

$code = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public static class MonkeClickWorker
{
    private const int WH_MOUSE_LL = 14;
    private const int WM_LBUTTONDOWN = 0x0201;
    private const int WM_LBUTTONUP = 0x0202;
    private const int WM_APP_SYNC_HOOK = 0x8001;
    private const uint LLMHF_INJECTED = 0x00000001;
    private const uint InputMouse = 0;
    private const uint MouseEventLeftDown = 0x0002;
    private const uint MouseEventLeftUp = 0x0004;
    private static readonly IntPtr MonkeExtraInfo = new IntPtr(0x4D4F4E4B);

    private delegate IntPtr LowLevelMouseProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int x; public int y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSLLHOOKSTRUCT
    {
        public POINT pt;
        public uint mouseData;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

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

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public POINT pt;
    }

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PeekMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax, uint wRemoveMsg);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelMouseProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostThreadMessage(uint idThread, int msg, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint period);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint period);

    private static readonly LowLevelMouseProc HookDelegate = HookCallback;
    private static readonly AutoResetEvent HoldEvent = new AutoResetEvent(false);

    private static IntPtr _hookId = IntPtr.Zero;
    private static uint _hookThreadId = 0;
    private static volatile bool _running = true;
    private static volatile bool _armed = false;
    private static volatile bool _physicalDown = false;
    private static volatile int _holdMs = 500;
    private static volatile int _intervalMs = 10;
    private static long _holdSeq = 0;

    private static INPUT CreateLeftInput(uint flags)
    {
        INPUT input = new INPUT();
        input.type = InputMouse;
        input.U.mi.dwFlags = flags;
        input.U.mi.dwExtraInfo = MonkeExtraInfo;
        return input;
    }

    private static void SendLeftClick()
    {
        INPUT[] inputs = new INPUT[2];
        inputs[0] = CreateLeftInput(MouseEventLeftDown);
        inputs[1] = CreateLeftInput(MouseEventLeftUp);

        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        if (sent != inputs.Length)
        {
            throw new InvalidOperationException("SendInput failed (" + Marshal.GetLastWin32Error() + ")");
        }
    }

    private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0 && _armed)
        {
            int msg = wParam.ToInt32();
            if (msg == WM_LBUTTONDOWN || msg == WM_LBUTTONUP)
            {
                MSLLHOOKSTRUCT info = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
                if ((info.flags & LLMHF_INJECTED) == 0 && info.dwExtraInfo != MonkeExtraInfo)
                {
                    if (msg == WM_LBUTTONDOWN)
                    {
                        _physicalDown = true;
                        Interlocked.Increment(ref _holdSeq);
                        HoldEvent.Set();
                    }
                    else
                    {
                        _physicalDown = false;
                        Interlocked.Increment(ref _holdSeq);
                        HoldEvent.Set();
                    }
                }
            }
        }
        return CallNextHookEx(_hookId, nCode, wParam, lParam);
    }

    private sealed class HookContext : ApplicationContext
    {
        public void SyncHook()
        {
            bool wantHook = _armed;
            if (wantHook && _hookId == IntPtr.Zero)
            {
                using (Process curProc = Process.GetCurrentProcess())
                using (ProcessModule curMod = curProc.MainModule)
                {
                    IntPtr hMod = GetModuleHandle(curMod != null ? curMod.ModuleName : null);
                    _hookId = SetWindowsHookEx(WH_MOUSE_LL, HookDelegate, hMod, 0);
                }
                if (_hookId == IntPtr.Zero)
                {
                    Console.WriteLine("HOOK_ERR " + Marshal.GetLastWin32Error());
                }
                else
                {
                    Console.WriteLine("HOOKED");
                }
                Console.Out.Flush();
            }
            else if (!wantHook && _hookId != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookId);
                _hookId = IntPtr.Zero;
                _physicalDown = false;
                Interlocked.Increment(ref _holdSeq);
                HoldEvent.Set();
            }
        }
    }

    private sealed class HookMessageFilter : IMessageFilter
    {
        private readonly HookContext _ctx;
        public HookMessageFilter(HookContext ctx) { _ctx = ctx; }

        public bool PreFilterMessage(ref Message m)
        {
            if (m.Msg == WM_APP_SYNC_HOOK)
            {
                _ctx.SyncHook();
                return true;
            }
            return false;
        }
    }

    private static void ClickLoopWorker()
    {
        while (_running)
        {
            if (!_armed || !_physicalDown)
            {
                HoldEvent.WaitOne(200);
                continue;
            }

            long seq = Interlocked.Read(ref _holdSeq);
            int holdMs = _holdMs;
            int intervalMs = _intervalMs;
            Stopwatch holdSw = Stopwatch.StartNew();

            while (_running && _armed && _physicalDown && Interlocked.Read(ref _holdSeq) == seq)
            {
                int remaining = holdMs - (int)holdSw.ElapsedMilliseconds;
                if (remaining <= 0) break;
                HoldEvent.WaitOne(remaining);
            }

            if (!_running || !_armed || !_physicalDown || Interlocked.Read(ref _holdSeq) != seq)
            {
                continue;
            }

            bool timerBoosted = false;
            try
            {
                if (intervalMs <= 20)
                {
                    timerBoosted = timeBeginPeriod(1) == 0;
                }

                Console.WriteLine("ACTIVE 1");
                Console.Out.Flush();

                Stopwatch clickSw = Stopwatch.StartNew();
                long nextDeadlineMs = 0;

                while (_running && _armed && _physicalDown && Interlocked.Read(ref _holdSeq) == seq)
                {
                    SendLeftClick();
                    nextDeadlineMs += intervalMs;

                    int remaining = (int)(nextDeadlineMs - clickSw.ElapsedMilliseconds);
                    if (remaining > 0)
                    {
                        HoldEvent.WaitOne(remaining);
                    }
                    else if (remaining < -intervalMs * 2)
                    {
                        nextDeadlineMs = clickSw.ElapsedMilliseconds;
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
                Console.WriteLine("ACTIVE 0");
                Console.Out.Flush();
            }
        }
    }

    public static void Run()
    {
        ManualResetEventSlim hookReady = new ManualResetEventSlim(false);
        HookContext hookCtx = null;

        Thread hookThread = new Thread(() =>
        {
            _hookThreadId = GetCurrentThreadId();
            MSG initMsg;
            PeekMessage(out initMsg, IntPtr.Zero, 0, 0, 0);
            hookCtx = new HookContext();
            Application.AddMessageFilter(new HookMessageFilter(hookCtx));
            EventHandler onIdle = null;
            onIdle = (s, e) =>
            {
                Application.Idle -= onIdle;
                hookCtx.SyncHook();
            };
            Application.Idle += onIdle;
            hookReady.Set();
            Application.Run(hookCtx);
            if (_hookId != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookId);
                _hookId = IntPtr.Zero;
            }
        });
        hookThread.IsBackground = true;
        hookThread.SetApartmentState(ApartmentState.STA);
        hookThread.Start();
        hookReady.Wait();

        Thread loopThread = new Thread(ClickLoopWorker);
        loopThread.IsBackground = true;
        loopThread.Start();

        Console.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.Length == 0) continue;

            if (line == "QUIT")
            {
                _armed = false;
                _physicalDown = false;
                Interlocked.Increment(ref _holdSeq);
                if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                break;
            }
            if (line == "DISARM")
            {
                _armed = false;
                _physicalDown = false;
                Interlocked.Increment(ref _holdSeq);
                HoldEvent.Set();
                if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                continue;
            }
            if (line.StartsWith("ARM "))
            {
                string[] p = line.Split(' ');
                if (p.Length >= 3)
                {
                    _holdMs = Math.Max(100, int.Parse(p[1]));
                    _intervalMs = Math.Max(10, int.Parse(p[2]));
                    _physicalDown = false;
                    Interlocked.Increment(ref _holdSeq);
                    _armed = true;
                    if (_hookThreadId != 0 && !PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero))
                    {
                        Thread.Sleep(10);
                        PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                    }
                }
            }
        }

        _running = false;
        HoldEvent.Set();
        if (hookCtx != null)
        {
            try { Application.ExitThread(); } catch { }
            if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, 0x0012, IntPtr.Zero, IntPtr.Zero);
        }
        hookThread.Join(500);
        loopThread.Join(500);
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies System.Windows.Forms
[MonkeClickWorker]::Run()
