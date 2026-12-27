# Hands and eyes for scripts/desktop-functions-test.mjs on Windows: real mouse and keyboard input, the windows on the
# screen, and pictures of it. Reads one JSON command per line and answers with one JSON line.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Hands {
  delegate bool Each(IntPtr window, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int x, int y, int data, UIntPtr extra);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint kind);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr LoadKeyboardLayout(string id, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
  static string Text(Func<StringBuilder, int, int> read) { var b = new StringBuilder(512); read(b, 512); return b.ToString(); }
  public class Info { public long id; public string title; public string kind; public uint process; public int x, y, width, height; }
  static Info Of(IntPtr w) {
    Rect r; uint p; GetWindowRect(w, out r); GetWindowThreadProcessId(w, out p);
    return new Info { id = w.ToInt64(), title = Text((b, n) => GetWindowText(w, b, n)), kind = Text((b, n) => GetClassName(w, b, n)), process = p, x = r.Left, y = r.Top, width = r.Right - r.Left, height = r.Bottom - r.Top };
  }
  public static Info[] Windows() {
    var list = new List<Info>();
    EnumWindows((w, d) => { if (IsWindowVisible(w)) { var i = Of(w); if (i.width > 1 && i.height > 1) list.Add(i); } return true; }, IntPtr.Zero);
    return list.ToArray();
  }
  public static Info[] Children(long parent) {
    var list = new List<Info>();
    EnumChildWindows(new IntPtr(parent), (w, d) => { if (IsWindowVisible(w)) list.Add(Of(w)); return true; }, IntPtr.Zero);
    return list.ToArray();
  }
  public static void Front(long w) { SetForegroundWindow(new IntPtr(w)); }
  public static void Move(int x, int y) { SetCursorPos(x, y); mouse_event(1, 0, 0, 0, UIntPtr.Zero); }
  public static void Button(string which, bool down) { mouse_event(which == "right" ? (down ? 8u : 16u) : (down ? 2u : 4u), 0, 0, 0, UIntPtr.Zero); }
  public static void Wheel(int steps) { mouse_event(0x800, 0, 0, 120 * steps, UIntPtr.Zero); }
  public static void Key(byte key, bool down) {
    bool extended = (key >= 0x21 && key <= 0x2E);
    keybd_event(key, (byte)MapVirtualKey(key, 0), (down ? 0u : 2u) | (extended ? 1u : 0u), UIntPtr.Zero);
  }
  // 1 = every window of the app's thread may ask for it; 0x50 = WM_INPUTLANGCHANGEREQUEST
  public static void Layout(string id, long window) { PostMessage(new IntPtr(window), 0x50, IntPtr.Zero, LoadKeyboardLayout(id, 1)); }
  public static long LayoutOf(long window) { uint p; return GetKeyboardLayout(GetWindowThreadProcessId(new IntPtr(window), out p)).ToInt64() & 0xFFFF; }
}
'@

function Find-Named($id, $name, $type) {
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$id)
  $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
  foreach ($one in $all) { if ($one.Current.Name -match $name -and -not $one.Current.IsOffscreen -and (-not $type -or $one.Current.ControlType.ProgrammaticName -eq "ControlType.$type")) { return $one } }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $c = $line | ConvertFrom-Json
    $answer = $true
    switch ($c.do) {
      'windows' { $answer = @([Hands]::Windows()) }
      'children' { $answer = @([Hands]::Children($c.id)) }
      'front' { [Hands]::Front($c.id) }
      'move' { [Hands]::Move($c.x, $c.y) }
      'down' { [Hands]::Button($c.button, $true) }
      'up' { [Hands]::Button($c.button, $false) }
      'wheel' { [Hands]::Wheel($c.steps) }
      'keydown' { [Hands]::Key($c.key, $true) }
      'keyup' { [Hands]::Key($c.key, $false) }
      'layout' { [Hands]::Layout($c.layout, $c.id) }
      'layoutof' { $answer = [Hands]::LayoutOf($c.id) }
      'type' { [System.Windows.Forms.SendKeys]::SendWait($c.text) }
      'names' {
        $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$c.id)
        $answer = @($root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.ControlType.ProgrammaticName.Replace('ControlType.', '') + ':' + $_.Current.Name } | Select-Object -First 200)
      }
      'press' {
        $found = Find-Named $c.id $c.name $c.type
        if (-not $found) { throw "nothing named $($c.name)" }
        $r = $found.Current.BoundingRectangle
        [Hands]::Move([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); [Hands]::Button('left', $true); [Hands]::Button('left', $false)
      }
      'hold' { $held = [IO.File]::Open($c.file, 'Open', 'Read', 'Read') }
      'letgo' { $held.Close() }
      'clipboard' { $answer = [string](Get-Clipboard -Raw) }
      'setclipboard' { Set-Clipboard -Value $c.text }
      'picture' {
        $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $image = New-Object System.Drawing.Bitmap $area.Width, $area.Height
        $canvas = [System.Drawing.Graphics]::FromImage($image)
        $canvas.CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
        $image.Save($c.file)
        $canvas.Dispose(); $image.Dispose()
      }
      default { throw "unknown command $($c.do)" }
    }
    [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 4 @{ ok = $true; value = $answer }))
  } catch {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ ok = $false; error = "$_" }))
  }
}
