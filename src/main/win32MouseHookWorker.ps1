Add-Type -AssemblyName System.Windows.Forms

$code = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public static class MonkeMouseHookWorker
{
    private const int WH_MOUSE_LL = 14;
    private const int WM_XBUTTONDOWN = 0x020B;
    private const int WM_XBUTTONUP = 0x020C;
    private const int WM_APP_SYNC_HOOK = 0x8001;
    private const int VK_SHIFT = 0x10;
    private const int VK_CONTROL = 0x11;
    private const int VK_MENU = 0x12;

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

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelMouseProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostThreadMessage(uint idThread, int msg, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    private static readonly object Gate = new object();
    private static readonly LowLevelMouseProc HookDelegate = HookCallback;
    private static readonly AutoResetEvent TriggerSignal = new AutoResetEvent(false);

    private static IntPtr _hookId = IntPtr.Zero;
    private static uint _hookThreadId = 0;
    private static int _targetButton = 0; // 0 = disabled, 1 = Mouse4, 2 = Mouse5
    private static bool _needCtrl = false;
    private static bool _needAlt = false;
    private static bool _needShift = false;
    private static int _swallowedMask = 0;
    private static long _generation = 0;
    private static volatile bool _running = true;

    private static bool IsKeyDown(int vk)
    {
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
    }

    private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int msg = wParam.ToInt32();
            if (msg == WM_XBUTTONDOWN || msg == WM_XBUTTONUP)
            {
                MSLLHOOKSTRUCT info = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(lParam);
                int xbtn = (int)((info.mouseData >> 16) & 0xFFFF);
                if (xbtn == 1 || xbtn == 2)
                {
                    int bit = (xbtn == 1) ? 1 : 2;
                    int targetBtn;
                    bool needCtrl, needAlt, needShift;
                    lock (Gate)
                    {
                        targetBtn = _targetButton;
                        needCtrl = _needCtrl;
                        needAlt = _needAlt;
                        needShift = _needShift;
                    }

                    if (msg == WM_XBUTTONDOWN)
                    {
                        if (targetBtn == xbtn
                            && IsKeyDown(VK_CONTROL) == needCtrl
                            && IsKeyDown(VK_MENU) == needAlt
                            && IsKeyDown(VK_SHIFT) == needShift)
                        {
                            _swallowedMask |= bit;
                            TriggerSignal.Set();
                            return (IntPtr)1;
                        }
                    }
                    else
                    {
                        if ((_swallowedMask & bit) != 0)
                        {
                            _swallowedMask &= ~bit;
                            return (IntPtr)1;
                        }
                    }
                }
            }
        }
        return CallNextHookEx(_hookId, nCode, wParam, lParam);
    }

    private sealed class HookContext : ApplicationContext
    {
        private void SyncHook()
        {
            bool wantHook;
            lock (Gate) { wantHook = _targetButton != 0; }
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
            else if (wantHook && _hookId != IntPtr.Zero)
            {
                Console.WriteLine("HOOKED");
                Console.Out.Flush();
            }
            else if (!wantHook && _hookId != IntPtr.Zero)
            {
                UnhookWindowsHookEx(_hookId);
                _hookId = IntPtr.Zero;
                _swallowedMask = 0;
            }
        }

        public void HandleCommandMessage()
        {
            SyncHook();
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
                _ctx.HandleCommandMessage();
                return true;
            }
            return false;
        }
    }

    public static void Run()
    {
        ManualResetEventSlim hookReady = new ManualResetEventSlim(false);
        HookContext hookCtx = null;

        Thread hookThread = new Thread(() =>
        {
            _hookThreadId = GetCurrentThreadId();
            hookCtx = new HookContext();
            Application.AddMessageFilter(new HookMessageFilter(hookCtx));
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

        Thread writerThread = new Thread(() =>
        {
            while (_running)
            {
                if (TriggerSignal.WaitOne(200) && _running)
                {
                    long gen;
                    lock (Gate) { gen = _generation; }
                    Console.WriteLine("TRIG " + gen);
                    Console.Out.Flush();
                }
            }
        });
        writerThread.IsBackground = true;
        writerThread.Start();

        Console.WriteLine("READY");
        Console.Out.Flush();

        string line;
        while ((line = Console.ReadLine()) != null)
        {
            line = line.Trim();
            if (line.Length == 0) continue;

            if (line == "QUIT")
            {
                lock (Gate) { _targetButton = 0; _generation++; }
                if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                break;
            }
            if (line == "CLEAR")
            {
                lock (Gate) { _targetButton = 0; _generation++; }
                if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                continue;
            }
            if (line.StartsWith("SET "))
            {
                string[] p = line.Split(' ');
                if (p.Length >= 5)
                {
                    lock (Gate)
                    {
                        _targetButton = int.Parse(p[1]);
                        _needCtrl = p[2] == "1";
                        _needAlt = p[3] == "1";
                        _needShift = p[4] == "1";
                        _generation++;
                    }
                    if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, WM_APP_SYNC_HOOK, IntPtr.Zero, IntPtr.Zero);
                }
            }
        }

        _running = false;
        TriggerSignal.Set();
        if (hookCtx != null)
        {
            try { Application.ExitThread(); } catch { }
            if (_hookThreadId != 0) PostThreadMessage(_hookThreadId, 0x0012 /* WM_QUIT */, IntPtr.Zero, IntPtr.Zero);
        }
        hookThread.Join(500);
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies System.Windows.Forms
[MonkeMouseHookWorker]::Run()
