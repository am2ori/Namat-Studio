using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("UTS PDF Studio Setup")]
[assembly: AssemblyDescription("Installer & File Association Setup for UTS PDF Studio")]
[assembly: AssemblyCompany("Umar Ali (umarali.cc)")]
[assembly: AssemblyProduct("UTS PDF Studio")]
[assembly: AssemblyCopyright("Copyright © Umar Ali - umarali.cc")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

namespace UtsPdfSetup
{
    static class Program
    {
        [DllImport("shell32.dll")]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        private const int SHCNE_ASSOCCHANGED = 0x08000000;
        private const uint SHCNF_IDLIST = 0x0000;

        [STAThread]
        static void Main(string[] args)
        {
            bool isAuto = args != null && args.Length > 0 && args[0] == "--auto";
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string appExePath = Path.Combine(baseDir, "UTS-PDF-Studio.exe");
            string icoPath = Path.Combine(baseDir, "desktop-host", "app.ico");

            if (!File.Exists(appExePath))
            {
                if (!isAuto)
                {
                    MessageBox.Show("لم يتم العثور على الملف التنفيذي UTS-PDF-Studio.exe في نفس المجلد!", "تثبيت UTS PDF Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                Environment.ExitCode = 1;
                return;
            }

            try
            {
                // 1. Register File Association in HKCU Registry for .pdf ("Open With" & Default App list)
                string progId = "UTSPDFStudio.PDF";
                string openCommand = "\"" + appExePath + "\" \"%1\"";
                string iconSpec = File.Exists(icoPath) ? "\"" + icoPath + "\",0" : "\"" + appExePath + "\",0";

                using (RegistryKey classesKey = Registry.CurrentUser.OpenSubKey(@"Software\Classes", true))
                {
                    using (RegistryKey progKey = classesKey.CreateSubKey(progId))
                    {
                        progKey.SetValue("", "UTS PDF Studio Document");
                        progKey.SetValue("FriendlyTypeName", "UTS PDF Studio Document");
                        using (RegistryKey iconKey = progKey.CreateSubKey("DefaultIcon"))
                        {
                            iconKey.SetValue("", iconSpec);
                        }
                        using (RegistryKey cmdKey = progKey.CreateSubKey(@"shell\open\command"))
                        {
                            cmdKey.SetValue("", openCommand);
                        }
                    }

                    using (RegistryKey appKey = classesKey.CreateSubKey(@"Applications\UTS-PDF-Studio.exe"))
                    {
                        appKey.SetValue("FriendlyAppName", "UTS PDF Studio - قارئ ومحرر PDF");
                        using (RegistryKey iconKey = appKey.CreateSubKey("DefaultIcon"))
                        {
                            iconKey.SetValue("", iconSpec);
                        }
                        using (RegistryKey supKey = appKey.CreateSubKey("SupportedTypes"))
                        {
                            supKey.SetValue(".pdf", "");
                        }
                        using (RegistryKey cmdKey = appKey.CreateSubKey(@"shell\open\command"))
                        {
                            cmdKey.SetValue("", openCommand);
                        }
                    }

                    using (RegistryKey pdfKey = classesKey.CreateSubKey(@".pdf\OpenWithProgids"))
                    {
                        pdfKey.SetValue(progId, "");
                    }
                }

                // 2. Create Desktop & Start Menu Shortcuts
                CreateShortcut(
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "UTS PDF Studio.lnk"),
                    appExePath,
                    baseDir,
                    "UTS PDF Studio v2.0.0 - Umar Ali (umarali.cc)",
                    icoPath
                );

                CreateShortcut(
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "UTS PDF Studio.lnk"),
                    appExePath,
                    baseDir,
                    "UTS PDF Studio v2.0.0 - Umar Ali (umarali.cc)",
                    icoPath
                );

                // 3. Notify Windows Explorer to refresh file & shortcut icons immediately
                try
                {
                    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, IntPtr.Zero, IntPtr.Zero);
                }
                catch { }

                if (isAuto)
                {
                    Console.WriteLine("INSTALL_SUCCESS");
                    return;
                }

                DialogResult dr = MessageBox.Show(
                    "تم تثبيت برنامج UTS PDF Studio (الإصدار v2.0.0) على جهازك بنجاح! ✓\n\n" +
                    "• تطوير وحقوق: Umar Ali (umarali.cc)\n" +
                    "• تم تحديث أيقونة البرنامج على سطح المكتب وقائمة ابدأ وملفات الـ PDF.\n" +
                    "• تم تسجيل البرنامج في نظام ويندوز لفتح ملفات الـ PDF (بدون الحاجة لأي سيرفر أو إنترنت).\n\n" +
                    "هل ترغب في تشغيل البرنامج الآن؟",
                    "تثبيت UTS PDF Studio v2.0.0 بنجاح",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Information,
                    MessageBoxDefaultButton.Button1,
                    MessageBoxOptions.RightAlign | MessageBoxOptions.RtlReading
                );

                if (dr == DialogResult.Yes)
                {
                    Process.Start(new ProcessStartInfo(appExePath) { WorkingDirectory = baseDir });
                }
            }
            catch (Exception ex)
            {
                if (!isAuto)
                {
                    MessageBox.Show("حدث خطأ أثناء التثبيت:\n" + ex.Message, "UTS PDF Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                Environment.ExitCode = 2;
            }
        }

        private static void CreateShortcut(string shortcutPath, string targetExe, string workDir, string description, string icoPath)
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic shortcut = shell.CreateShortcut(shortcutPath);
            shortcut.TargetPath = targetExe;
            shortcut.WorkingDirectory = workDir;
            shortcut.Description = description;
            if (File.Exists(icoPath))
            {
                shortcut.IconLocation = icoPath + ",0";
            }
            else
            {
                shortcut.IconLocation = targetExe + ",0";
            }
            shortcut.Save();
        }
    }
}
