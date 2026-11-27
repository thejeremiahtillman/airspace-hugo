// Deckbar helper: watches the windows that would appear on the Windows taskbar,
// renders a key image per app, and focuses / closes windows on request.
//
// Protocol (UTF-8, one message per line):
//   stdout  {"type":"image","key":"...","data":"data:image/png;base64,..."}
//           {"type":"apps","apps":[{"id","name","title","exe","count","active","image"}]}
//   stdin   activate <TAB> appId <TAB> minimize|cycle
//           close    <TAB> appId
//           closeall <TAB> keep.exe <TAB> keep2.exe ...
//           quit
//
// This file is compiled on the user's machine with the C# compiler that ships
// with .NET Framework 4.x, so it must stay within C# 5 syntax.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Xml;

internal static class Native
{
    public delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);

    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_TOOLWINDOW = 0x00000080;
    public const int WS_EX_APPWINDOW = 0x00040000;
    public const int WS_EX_NOACTIVATE = 0x08000000;
    public const uint GW_OWNER = 4;
    public const uint GA_ROOTOWNER = 3;
    public const int SW_MINIMIZE = 6;
    public const int SW_RESTORE = 9;
    public const uint WM_CLOSE = 0x0010;
    public const uint WM_GETICON = 0x007F;
    public const int GCLP_HICON = -14;
    public const int DWMWA_CLOAKED = 14;
    public const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    public const byte VK_MENU = 0x12;
    public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const uint SMTO_ABORTIFHUNG = 0x0002;

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hwnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextLength(IntPtr hwnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    public static extern int GetWindowLong(IntPtr hwnd, int index);

    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr hwnd, uint cmd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);

    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint attach, uint attachTo, bool on);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")]
    private static extern IntPtr GetClassLongPtr64(IntPtr hwnd, int index);

    [DllImport("user32.dll", EntryPoint = "GetClassLongW")]
    private static extern uint GetClassLong32(IntPtr hwnd, int index);

    public static IntPtr GetClassLongPtr(IntPtr hwnd, int index)
    {
        if (IntPtr.Size == 8)
        {
            return GetClassLongPtr64(hwnd, index);
        }
        return new IntPtr((long)GetClassLong32(hwnd, index));
    }

    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);

    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(IntPtr handle);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, uint[] ids, uint count, uint flags);

    [DllImport("user32.dll")]
    public static extern bool DestroyIcon(IntPtr icon);
}

internal sealed class Win
{
    public IntPtr Hwnd;
    public string Title;
    public string AppId;
    public string ExePath;
    public string Name;
}

internal sealed class App
{
    public string Id;
    public string Name;
    public string ExePath;
    public bool Active;
    public List<Win> Windows = new List<Win>();
}

internal sealed class Resolved
{
    public uint Pid;
    public string AppId;
    public string ExePath;
    public string Name;
}

internal static class Program
{
    private const int KeySize = 144;

    private static readonly object Sync = new object();
    private static readonly HashSet<string> IgnoredClasses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow",
        "XamlExplorerHostIslandWindow", "TopLevelWindowForOverflowXamlIsland"
    };

    // App ids in the order the apps were first seen, so keys do not shuffle.
    private static readonly List<string> Order = new List<string>();
    private static readonly Dictionary<IntPtr, Resolved> ResolvedByHwnd = new Dictionary<IntPtr, Resolved>();
    private static readonly Dictionary<string, string> NameByPath = new Dictionary<string, string>();
    private static readonly Dictionary<string, Bitmap> IconByApp = new Dictionary<string, Bitmap>();
    private static readonly HashSet<string> SentImages = new HashSet<string>();
    private static string lastPayload = "";
    private static TextWriter output;

    private static int Main(string[] args)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        TextReader input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));

        if (args.Length > 0 && args[0] == "--once")
        {
            Poll();
            return 0;
        }

        Thread poller = new Thread(PollLoop);
        poller.IsBackground = true;
        poller.Start();

        string line;
        while ((line = input.ReadLine()) != null)
        {
            line = line.Trim('\r', '\n', ' ');
            if (line.Length == 0)
            {
                continue;
            }
            if (line == "quit")
            {
                break;
            }
            try
            {
                Handle(line.Split('\t'));
            }
            catch (Exception ex)
            {
                Log("command failed: " + ex.Message);
            }
        }
        // stdin closed: the plugin is gone, so are we.
        return 0;
    }

    private static void PollLoop()
    {
        while (true)
        {
            try
            {
                Poll();
            }
            catch (Exception ex)
            {
                Log("poll failed: " + ex.Message);
            }
            Thread.Sleep(400);
        }
    }

    // ---------------------------------------------------------------- commands

    private static void Handle(string[] parts)
    {
        string command = parts[0];
        lock (Sync)
        {
            List<App> apps = Scan();
            if (command == "activate" && parts.Length >= 2)
            {
                App app = Find(apps, parts[1]);
                if (app != null)
                {
                    Activate(app, parts.Length >= 3 && parts[2] == "minimize");
                }
            }
            else if (command == "close" && parts.Length >= 2)
            {
                App app = Find(apps, parts[1]);
                if (app != null)
                {
                    CloseApp(app);
                }
            }
            else if (command == "closeall")
            {
                HashSet<string> keep = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                for (int i = 1; i < parts.Length; i++)
                {
                    string name = parts[i].Trim();
                    if (name.Length == 0)
                    {
                        continue;
                    }
                    keep.Add(name);
                    if (!name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                    {
                        keep.Add(name + ".exe");
                    }
                }
                foreach (App app in apps)
                {
                    string exe = app.ExePath == null ? "" : Path.GetFileName(app.ExePath);
                    if (!keep.Contains(exe))
                    {
                        CloseApp(app);
                    }
                }
            }
        }
        // Let the window manager settle, then push the new state right away.
        Thread.Sleep(120);
        Poll();
    }

    private static App Find(List<App> apps, string id)
    {
        foreach (App app in apps)
        {
            if (app.Id == id)
            {
                return app;
            }
        }
        return null;
    }

    private static void Activate(App app, bool minimizeIfFocused)
    {
        if (app.Windows.Count == 0)
        {
            return;
        }
        // Windows are in Z order, so index 0 is the one used most recently.
        if (!app.Active)
        {
            Focus(app.Windows[0].Hwnd);
        }
        else if (app.Windows.Count > 1)
        {
            // Already in front: walk through the app's other windows.
            Focus(app.Windows[app.Windows.Count - 1].Hwnd);
        }
        else if (minimizeIfFocused)
        {
            Native.ShowWindowAsync(app.Windows[0].Hwnd, Native.SW_MINIMIZE);
        }
    }

    private static void Focus(IntPtr hwnd)
    {
        if (Native.IsIconic(hwnd))
        {
            Native.ShowWindowAsync(hwnd, Native.SW_RESTORE);
        }

        // Windows only lets the foreground thread hand over focus, so borrow its input queue.
        IntPtr foreground = Native.GetForegroundWindow();
        uint ignored;
        uint foregroundThread = foreground == IntPtr.Zero ? 0 : Native.GetWindowThreadProcessId(foreground, out ignored);
        uint self = Native.GetCurrentThreadId();
        bool attached = foregroundThread != 0 && foregroundThread != self && Native.AttachThreadInput(self, foregroundThread, true);
        Native.BringWindowToTop(hwnd);
        Native.SetForegroundWindow(hwnd);
        if (attached)
        {
            Native.AttachThreadInput(self, foregroundThread, false);
        }

        Thread.Sleep(30);
        if (Native.GetForegroundWindow() != hwnd)
        {
            // Fallback: a synthetic Alt press makes this process eligible to set the foreground window.
            Native.keybd_event(Native.VK_MENU, 0, Native.KEYEVENTF_EXTENDEDKEY, UIntPtr.Zero);
            Native.SetForegroundWindow(hwnd);
            Native.keybd_event(Native.VK_MENU, 0, Native.KEYEVENTF_EXTENDEDKEY | Native.KEYEVENTF_KEYUP, UIntPtr.Zero);
        }
    }

    private static void CloseApp(App app)
    {
        foreach (Win win in app.Windows)
        {
            Native.PostMessage(win.Hwnd, Native.WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }
    }

    // ---------------------------------------------------------------- scanning

    private static void Poll()
    {
        lock (Sync)
        {
            List<App> apps = Scan();
            StringBuilder json = new StringBuilder();
            List<string> images = new List<string>();
            json.Append("{\"type\":\"apps\",\"apps\":[");
            for (int i = 0; i < apps.Count; i++)
            {
                App app = apps[i];
                string imageKey = app.Id + "|" + Math.Min(app.Windows.Count, 10) + "|" + (app.Active ? "1" : "0");
                if (!SentImages.Contains(imageKey))
                {
                    string data = Render(app);
                    images.Add("{\"type\":\"image\",\"key\":" + Json(imageKey) + ",\"data\":\"data:image/png;base64," + data + "\"}");
                    SentImages.Add(imageKey);
                }
                if (i > 0)
                {
                    json.Append(',');
                }
                json.Append("{\"id\":").Append(Json(app.Id));
                json.Append(",\"name\":").Append(Json(app.Name));
                json.Append(",\"title\":").Append(Json(app.Windows[0].Title));
                json.Append(",\"exe\":").Append(Json(app.ExePath == null ? "" : Path.GetFileName(app.ExePath)));
                json.Append(",\"count\":").Append(app.Windows.Count);
                json.Append(",\"active\":").Append(app.Active ? "true" : "false");
                json.Append(",\"image\":").Append(Json(imageKey)).Append('}');
            }
            json.Append("]}");

            string payload = json.ToString();
            if (payload == lastPayload)
            {
                return;
            }
            lastPayload = payload;
            foreach (string image in images)
            {
                output.WriteLine(image);
            }
            output.WriteLine(payload);
            output.Flush();
        }
    }

    private static List<App> Scan()
    {
        List<IntPtr> handles = new List<IntPtr>();
        Native.EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
        {
            if (IsTaskbarWindow(hwnd))
            {
                handles.Add(hwnd);
            }
            return true;
        }, IntPtr.Zero);

        IntPtr foreground = Native.GetForegroundWindow();
        IntPtr foregroundRoot = foreground == IntPtr.Zero ? IntPtr.Zero : Native.GetAncestor(foreground, Native.GA_ROOTOWNER);

        Dictionary<string, App> byId = new Dictionary<string, App>();
        HashSet<IntPtr> alive = new HashSet<IntPtr>();
        foreach (IntPtr hwnd in handles)
        {
            alive.Add(hwnd);
            Win win = Describe(hwnd);
            App app;
            if (!byId.TryGetValue(win.AppId, out app))
            {
                app = new App();
                app.Id = win.AppId;
                app.Name = win.Name;
                app.ExePath = win.ExePath;
                byId[win.AppId] = app;
            }
            app.Windows.Add(win);
            if (hwnd == foreground || hwnd == foregroundRoot)
            {
                app.Active = true;
            }
        }

        // Forget windows that are gone.
        List<IntPtr> stale = new List<IntPtr>();
        foreach (IntPtr hwnd in ResolvedByHwnd.Keys)
        {
            if (!alive.Contains(hwnd))
            {
                stale.Add(hwnd);
            }
        }
        foreach (IntPtr hwnd in stale)
        {
            ResolvedByHwnd.Remove(hwnd);
        }

        Order.RemoveAll(delegate(string id) { return !byId.ContainsKey(id); });
        foreach (string id in byId.Keys)
        {
            if (!Order.Contains(id))
            {
                Order.Add(id);
            }
        }

        List<App> apps = new List<App>();
        foreach (string id in Order)
        {
            apps.Add(byId[id]);
        }
        return apps;
    }

    // The same rule the shell uses to decide whether a window gets a taskbar button.
    private static bool IsTaskbarWindow(IntPtr hwnd)
    {
        if (!Native.IsWindowVisible(hwnd))
        {
            return false;
        }
        int ex = Native.GetWindowLong(hwnd, Native.GWL_EXSTYLE);
        if ((ex & Native.WS_EX_TOOLWINDOW) != 0)
        {
            return false;
        }
        if ((ex & Native.WS_EX_APPWINDOW) == 0)
        {
            if (Native.GetWindow(hwnd, Native.GW_OWNER) != IntPtr.Zero)
            {
                return false;
            }
            if ((ex & Native.WS_EX_NOACTIVATE) != 0)
            {
                return false;
            }
        }
        int cloaked;
        if (Native.DwmGetWindowAttribute(hwnd, Native.DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0)
        {
            // Suspended store apps and windows on other virtual desktops.
            return false;
        }
        if (Native.GetWindowTextLength(hwnd) == 0)
        {
            return false;
        }
        return !IgnoredClasses.Contains(ClassName(hwnd));
    }

    private static Win Describe(IntPtr hwnd)
    {
        Win win = new Win();
        win.Hwnd = hwnd;
        win.Title = WindowTitle(hwnd);

        uint pid;
        Native.GetWindowThreadProcessId(hwnd, out pid);

        Resolved resolved;
        if (!ResolvedByHwnd.TryGetValue(hwnd, out resolved) || resolved.Pid != pid)
        {
            resolved = Resolve(hwnd, pid, win.Title);
        }
        win.AppId = resolved.AppId;
        win.ExePath = resolved.ExePath;
        win.Name = resolved.Name;
        return win;
    }

    private static Resolved Resolve(IntPtr hwnd, uint pid, string title)
    {
        Resolved resolved = new Resolved();
        resolved.Pid = pid;
        string path = ProcessPath(pid);

        if (ClassName(hwnd) == "ApplicationFrameWindow")
        {
            // Store apps live inside a shared frame host; the real app owns a child window.
            string hosted = HostedAppPath(hwnd, pid);
            if (hosted == null)
            {
                // Not resolvable while minimized. Do not cache, try again on the next poll.
                resolved.AppId = "frame:" + hwnd.ToInt64();
                resolved.ExePath = path;
                resolved.Name = title;
                return resolved;
            }
            resolved.AppId = "uwp:" + hosted.ToLowerInvariant();
            resolved.ExePath = hosted;
            resolved.Name = title;
        }
        else if (path == null)
        {
            resolved.AppId = "pid:" + pid;
            resolved.Name = title;
        }
        else
        {
            resolved.AppId = path.ToLowerInvariant();
            resolved.ExePath = path;
            resolved.Name = FriendlyName(path);
        }
        ResolvedByHwnd[hwnd] = resolved;
        return resolved;
    }

    private static string HostedAppPath(IntPtr frame, uint framePid)
    {
        string found = null;
        Native.EnumChildWindows(frame, delegate(IntPtr child, IntPtr lParam)
        {
            uint childPid;
            Native.GetWindowThreadProcessId(child, out childPid);
            if (childPid != framePid && childPid != 0)
            {
                found = ProcessPath(childPid);
                if (found != null)
                {
                    return false;
                }
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    private static string ProcessPath(uint pid)
    {
        IntPtr process = Native.OpenProcess(Native.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process == IntPtr.Zero)
        {
            return null;
        }
        try
        {
            StringBuilder buffer = new StringBuilder(1024);
            uint size = (uint)buffer.Capacity;
            if (Native.QueryFullProcessImageName(process, 0, buffer, ref size))
            {
                return buffer.ToString(0, (int)size);
            }
            return null;
        }
        finally
        {
            Native.CloseHandle(process);
        }
    }

    private static string FriendlyName(string path)
    {
        string name;
        if (NameByPath.TryGetValue(path, out name))
        {
            return name;
        }
        name = null;
        try
        {
            name = FileVersionInfo.GetVersionInfo(path).FileDescription;
        }
        catch (Exception)
        {
            name = null;
        }
        if (name == null || name.Trim().Length == 0)
        {
            name = Path.GetFileNameWithoutExtension(path);
        }
        name = name.Trim();
        NameByPath[path] = name;
        return name;
    }

    private static string WindowTitle(IntPtr hwnd)
    {
        int length = Native.GetWindowTextLength(hwnd);
        StringBuilder buffer = new StringBuilder(length + 2);
        Native.GetWindowText(hwnd, buffer, buffer.Capacity);
        return buffer.ToString();
    }

    private static string ClassName(IntPtr hwnd)
    {
        StringBuilder buffer = new StringBuilder(256);
        Native.GetClassName(hwnd, buffer, buffer.Capacity);
        return buffer.ToString();
    }

    // ---------------------------------------------------------------- icons

    private static Bitmap IconFor(App app)
    {
        Bitmap icon;
        if (IconByApp.TryGetValue(app.Id, out icon))
        {
            return icon;
        }
        icon = null;
        if (app.ExePath != null)
        {
            icon = PackageLogo(app.ExePath);
            if (icon == null)
            {
                icon = ExeIcon(app.ExePath);
            }
        }
        if (icon == null)
        {
            icon = WindowIcon(app.Windows[0].Hwnd);
        }
        // Frame windows that are not resolved yet may get a better icon later.
        if (!app.Id.StartsWith("frame:"))
        {
            IconByApp[app.Id] = icon;
        }
        return icon;
    }

    private static Bitmap ExeIcon(string path)
    {
        try
        {
            IntPtr[] icons = new IntPtr[1];
            uint[] ids = new uint[1];
            uint got = Native.PrivateExtractIcons(path, 0, 256, 256, icons, ids, 1, 0);
            if (got == 0 || got == 0xFFFFFFFF || icons[0] == IntPtr.Zero)
            {
                return null;
            }
            return FromHandle(icons[0], true);
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static Bitmap WindowIcon(IntPtr hwnd)
    {
        try
        {
            IntPtr icon;
            Native.SendMessageTimeout(hwnd, Native.WM_GETICON, new IntPtr(1), IntPtr.Zero, Native.SMTO_ABORTIFHUNG, 200, out icon);
            if (icon == IntPtr.Zero)
            {
                icon = Native.GetClassLongPtr(hwnd, Native.GCLP_HICON);
            }
            if (icon == IntPtr.Zero)
            {
                return null;
            }
            // Owned by the window, so it must not be destroyed here.
            return FromHandle(icon, false);
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static Bitmap FromHandle(IntPtr handle, bool destroy)
    {
        try
        {
            using (Icon icon = Icon.FromHandle(handle))
            {
                return icon.ToBitmap();
            }
        }
        finally
        {
            if (destroy)
            {
                Native.DestroyIcon(handle);
            }
        }
    }

    // Packaged (Store) apps keep their logo as PNG files next to an AppxManifest.xml.
    private static Bitmap PackageLogo(string exePath)
    {
        try
        {
            string dir = Path.GetDirectoryName(exePath);
            string manifest = null;
            for (int i = 0; i < 4 && dir != null; i++)
            {
                string candidate = Path.Combine(dir, "AppxManifest.xml");
                if (File.Exists(candidate))
                {
                    manifest = candidate;
                    break;
                }
                dir = Path.GetDirectoryName(dir);
            }
            if (manifest == null)
            {
                return null;
            }

            XmlDocument doc = new XmlDocument();
            doc.Load(manifest);
            string logo = null;
            foreach (XmlNode node in doc.GetElementsByTagName("*"))
            {
                if (node.LocalName == "VisualElements" && node.Attributes != null && node.Attributes["Square44x44Logo"] != null)
                {
                    logo = node.Attributes["Square44x44Logo"].Value;
                    break;
                }
            }
            if (logo == null)
            {
                return null;
            }

            string full = Path.Combine(dir, logo);
            string folder = Path.GetDirectoryName(full);
            string stem = Path.GetFileNameWithoutExtension(full);
            string extension = Path.GetExtension(full);
            string best = null;
            int bestScore = -1;
            foreach (string file in Directory.GetFiles(folder, stem + "*" + extension))
            {
                string name = Path.GetFileName(file).ToLowerInvariant();
                if (name.Contains("contrast-"))
                {
                    continue;
                }
                int score = 1;
                int size = NumberAfter(name, "targetsize-");
                if (size > 0)
                {
                    score = size <= 256 ? size : 1;
                    if (name.Contains("altform-unplated"))
                    {
                        score += 1000;
                    }
                    if (name.Contains("lightunplated"))
                    {
                        score -= 500;
                    }
                }
                else
                {
                    int scale = NumberAfter(name, "scale-");
                    if (scale > 0)
                    {
                        score = scale * 44 / 100;
                    }
                }
                if (score > bestScore)
                {
                    bestScore = score;
                    best = file;
                }
            }
            if (best == null)
            {
                return null;
            }
            using (Image image = Image.FromFile(best))
            {
                return new Bitmap(image);
            }
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static int NumberAfter(string text, string marker)
    {
        int at = text.IndexOf(marker, StringComparison.Ordinal);
        if (at < 0)
        {
            return 0;
        }
        int value = 0;
        for (int i = at + marker.Length; i < text.Length && char.IsDigit(text[i]); i++)
        {
            value = value * 10 + (text[i] - '0');
        }
        return value;
    }

    // ---------------------------------------------------------------- rendering

    private static string Render(App app)
    {
        Bitmap icon = IconFor(app);
        using (Bitmap canvas = new Bitmap(KeySize, KeySize, PixelFormat.Format32bppArgb))
        using (Graphics g = Graphics.FromImage(canvas))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.TextRenderingHint = TextRenderingHint.AntiAlias;
            g.Clear(Color.Black);

            using (GraphicsPath tile = Rounded(new RectangleF(3, 3, KeySize - 6, KeySize - 6), 22))
            {
                using (SolidBrush fill = new SolidBrush(app.Active ? Color.FromArgb(30, 38, 54) : Color.FromArgb(18, 20, 26)))
                {
                    g.FillPath(fill, tile);
                }
                if (app.Active)
                {
                    using (Pen outline = new Pen(Color.FromArgb(76, 194, 255), 5))
                    {
                        g.DrawPath(outline, tile);
                    }
                }
            }

            RectangleF iconArea = new RectangleF(34, 14, 76, 76);
            if (icon != null)
            {
                g.DrawImage(icon, iconArea);
            }
            else
            {
                DrawLetterTile(g, iconArea, app.Name);
            }

            if (app.Windows.Count > 1)
            {
                string label = app.Windows.Count > 9 ? "9+" : app.Windows.Count.ToString();
                RectangleF badge = new RectangleF(96, 8, 40, 40);
                using (SolidBrush fill = new SolidBrush(Color.FromArgb(245, 247, 250)))
                {
                    g.FillEllipse(fill, badge);
                }
                using (Font font = new Font("Segoe UI", 22, FontStyle.Bold, GraphicsUnit.Pixel))
                using (SolidBrush ink = new SolidBrush(Color.FromArgb(16, 18, 24)))
                using (StringFormat center = new StringFormat())
                {
                    center.Alignment = StringAlignment.Center;
                    center.LineAlignment = StringAlignment.Center;
                    g.DrawString(label, font, ink, badge, center);
                }
            }

            using (MemoryStream stream = new MemoryStream())
            {
                canvas.Save(stream, ImageFormat.Png);
                return Convert.ToBase64String(stream.ToArray());
            }
        }
    }

    private static void DrawLetterTile(Graphics g, RectangleF area, string name)
    {
        int hash = 0;
        foreach (char c in name)
        {
            hash = (hash * 31 + c) & 0xFFFF;
        }
        Color[] palette = new Color[]
        {
            Color.FromArgb(0, 120, 212), Color.FromArgb(16, 137, 62), Color.FromArgb(202, 80, 16),
            Color.FromArgb(136, 23, 152), Color.FromArgb(0, 153, 188), Color.FromArgb(194, 57, 52)
        };
        using (GraphicsPath shape = Rounded(area, 16))
        using (SolidBrush fill = new SolidBrush(palette[hash % palette.Length]))
        {
            g.FillPath(fill, shape);
        }
        string letter = name.Length > 0 ? name.Substring(0, 1).ToUpperInvariant() : "?";
        using (Font font = new Font("Segoe UI", 46, FontStyle.Bold, GraphicsUnit.Pixel))
        using (StringFormat center = new StringFormat())
        {
            center.Alignment = StringAlignment.Center;
            center.LineAlignment = StringAlignment.Center;
            g.DrawString(letter, font, Brushes.White, area, center);
        }
    }

    private static GraphicsPath Rounded(RectangleF r, float radius)
    {
        float d = radius * 2;
        GraphicsPath path = new GraphicsPath();
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    // ---------------------------------------------------------------- output

    private static string Json(string value)
    {
        if (value == null)
        {
            return "\"\"";
        }
        StringBuilder sb = new StringBuilder(value.Length + 2);
        sb.Append('"');
        foreach (char c in value)
        {
            if (c == '"' || c == '\\')
            {
                sb.Append('\\').Append(c);
            }
            else if (c < 0x20 || c == 0x2028 || c == 0x2029)
            {
                sb.Append("\\u").Append(((int)c).ToString("x4"));
            }
            else
            {
                sb.Append(c);
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    private static void Log(string message)
    {
        lock (Sync)
        {
            output.WriteLine("{\"type\":\"log\",\"message\":" + Json(message) + "}");
            output.Flush();
        }
    }
}
