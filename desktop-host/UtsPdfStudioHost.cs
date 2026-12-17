using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("UTS PDF Studio")]
[assembly: AssemblyDescription("UTS PDF Studio - Comprehensive Arabic & English PDF Reader & Editor")]
[assembly: AssemblyCompany("Umar Ali (umarali.cc)")]
[assembly: AssemblyProduct("UTS PDF Studio")]
[assembly: AssemblyCopyright("Copyright © Umar Ali - umarali.cc")]
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyFileVersion("2.0.0.0")]

namespace UtsPdfStudio
{
    class PendingPdfFile
    {
        public int Id;
        public string FullPath;
        public string FileName;
        public bool Consumed;
    }

    static class Program
    {
        private const int PORT = 45787;
        private static readonly object syncLock = new object();
        private static List<PendingPdfFile> pendingFiles = new List<PendingPdfFile>();
        private static int nextId = 1;
        private static DateTime lastHeartbeat = DateTime.UtcNow;
        private static bool hasConnectedOnce = false;

        [STAThread]
        static void Main(string[] args)
        {
            if (args != null && args.Length > 0 && args[0] == "--self-test")
            {
                return;
            }

            string candidateFile = null;
            if (args != null && args.Length > 0 && !string.IsNullOrWhiteSpace(args[0]))
            {
                if (File.Exists(args[0]))
                {
                    candidateFile = Path.GetFullPath(args[0]);
                }
            }

            // Check if an instance of UTS PDF Studio is already running on PORT
            if (IsServerRunning())
            {
                if (candidateFile != null)
                {
                    try
                    {
                        string url = "http://127.0.0.1:" + PORT + "/api/enqueue-file?path=" + Uri.EscapeDataString(candidateFile);
                        using (var wc = new WebClient())
                        {
                            wc.Encoding = Encoding.UTF8;
                            wc.DownloadString(url);
                        }
                    }
                    catch { }
                }
                else
                {
                    LaunchAppWindow("http://127.0.0.1:" + PORT + "/");
                }
                return;
            }

            if (candidateFile != null)
            {
                EnqueueFileInternal(candidateFile);
            }

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string distDir = Path.Combine(baseDir, "dist");
            if (!Directory.Exists(distDir))
            {
                MessageBox.Show("لم يتم العثور على مجلد البرنامج dist في:\n" + distDir, "UTS PDF Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return;
            }

            Thread serverThread = new Thread(() => RunHttpServer(distDir));
            serverThread.IsBackground = true;
            serverThread.Start();

            Thread.Sleep(150);
            LaunchAppWindow("http://127.0.0.1:" + PORT + "/");

            // Keep alive while the app window is open (sending heartbeats via /api/pending-files)
            while (true)
            {
                Thread.Sleep(1500);
                double idleSeconds = (DateTime.UtcNow - lastHeartbeat).TotalSeconds;
                if (hasConnectedOnce && idleSeconds > 8.0)
                {
                    break;
                }
                if (!hasConnectedOnce && idleSeconds > 40.0)
                {
                    break;
                }
            }
        }

        private static void EnqueueFileInternal(string fullPath)
        {
            lock (syncLock)
            {
                pendingFiles.Add(new PendingPdfFile
                {
                    Id = nextId++,
                    FullPath = fullPath,
                    FileName = Path.GetFileName(fullPath),
                    Consumed = false
                });
            }
        }

        private static bool IsServerRunning()
        {
            try
            {
                using (var client = new TcpClient())
                {
                    var result = client.BeginConnect("127.0.0.1", PORT, null, null);
                    bool success = result.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(200));
                    if (success && client.Connected)
                    {
                        client.EndConnect(result);
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static void LaunchAppWindow(string url)
        {
            string[] browsers = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe")
            };

            string flags = "--app=" + url +
                           " --window-size=1320,880" +
                           " --disable-features=Translate,TranslateUI,EdgeTranslate,msTranslate" +
                           " --disable-translate" +
                           " --no-first-run" +
                           " --no-default-browser-check";

            foreach (string browserPath in browsers)
            {
                if (File.Exists(browserPath))
                {
                    ProcessStartInfo psi = new ProcessStartInfo
                    {
                        FileName = browserPath,
                        Arguments = flags,
                        UseShellExecute = false
                    };
                    Process.Start(psi);
                    return;
                }
            }

            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }

        private static void RunHttpServer(string distDir)
        {
            HttpListener listener = new HttpListener();
            listener.Prefixes.Add("http://127.0.0.1:" + PORT + "/");
            listener.Start();

            while (listener.IsListening)
            {
                try
                {
                    var context = listener.GetContext();
                    ThreadPool.QueueUserWorkItem(_ => HandleRequest(context, distDir));
                }
                catch
                {
                    break;
                }
            }
        }

        private static string EscapeJson(string s)
        {
            if (s == null) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        private static byte[] ReadRequestBody(HttpListenerRequest req)
        {
            using (var ms = new MemoryStream())
            {
                byte[] buffer = new byte[65536];
                int read;
                while ((read = req.InputStream.Read(buffer, 0, buffer.Length)) > 0)
                {
                    ms.Write(buffer, 0, read);
                }
                return ms.ToArray();
            }
        }

        private static void HandleRequest(HttpListenerContext ctx, string distDir)
        {
            string path = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath);
            var res = ctx.Response;
            res.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
            res.Headers.Add("Pragma", "no-cache");
            res.Headers.Add("Access-Control-Allow-Origin", "*");
            res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            res.Headers.Add("Access-Control-Allow-Headers", "Content-Type");

            if (ctx.Request.HttpMethod == "OPTIONS")
            {
                res.StatusCode = 200;
                res.Close();
                return;
            }

            try
            {
                if (path == "/api/enqueue-file")
                {
                    string fPath = ctx.Request.QueryString["path"];
                    if (!string.IsNullOrWhiteSpace(fPath) && File.Exists(fPath))
                    {
                        EnqueueFileInternal(fPath);
                    }
                    double idle = (DateTime.UtcNow - lastHeartbeat).TotalSeconds;
                    if (!hasConnectedOnce || idle > 2.2)
                    {
                        LaunchAppWindow("http://127.0.0.1:" + PORT + "/");
                    }
                    WriteText(res, "{\"ok\":true}", "application/json; charset=utf-8");
                    return;
                }

                // Update heartbeat for requests coming from the open app window
                lastHeartbeat = DateTime.UtcNow;
                hasConnectedOnce = true;

                if (path == "/api/pending-files")
                {
                    StringBuilder sb = new StringBuilder();
                    sb.Append("[");
                    lock (syncLock)
                    {
                        bool first = true;
                        foreach (var item in pendingFiles)
                        {
                            if (!item.Consumed && File.Exists(item.FullPath))
                            {
                                if (!first) sb.Append(",");
                                sb.Append("{\"id\":" + item.Id + ",\"fileName\":\"" + EscapeJson(item.FileName) + "\",\"fullPath\":\"" + EscapeJson(item.FullPath) + "\"}");
                                first = false;
                            }
                        }
                    }
                    sb.Append("]");
                    WriteText(res, sb.ToString(), "application/json; charset=utf-8");
                    return;
                }

                if (path == "/api/file-bytes")
                {
                    string idStr = ctx.Request.QueryString["id"];
                    int idVal;
                    PendingPdfFile found = null;
                    if (int.TryParse(idStr, out idVal))
                    {
                        lock (syncLock)
                        {
                            foreach (var item in pendingFiles)
                            {
                                if (item.Id == idVal)
                                {
                                    found = item;
                                    item.Consumed = true;
                                    break;
                                }
                            }
                        }
                    }

                    if (found != null && File.Exists(found.FullPath))
                    {
                        byte[] bytes = File.ReadAllBytes(found.FullPath);
                        res.ContentType = "application/pdf";
                        res.ContentLength64 = bytes.Length;
                        res.OutputStream.Write(bytes, 0, bytes.Length);
                        res.OutputStream.Close();
                        return;
                    }
                    res.StatusCode = 404;
                    res.Close();
                    return;
                }

                // Direct Overwrite Save endpoint for Desktop files
                if (path == "/api/save-overwrite" && ctx.Request.HttpMethod == "POST")
                {
                    string targetPath = ctx.Request.QueryString["path"];
                    if (!string.IsNullOrWhiteSpace(targetPath) && targetPath.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
                    {
                        byte[] bodyBytes = ReadRequestBody(ctx.Request);
                        if (bodyBytes != null && bodyBytes.Length > 0)
                        {
                            File.WriteAllBytes(targetPath, bodyBytes);
                            WriteText(res, "{\"ok\":true,\"savedPath\":\"" + EscapeJson(targetPath) + "\"}", "application/json; charset=utf-8");
                            return;
                        }
                    }
                    res.StatusCode = 400;
                    WriteText(res, "{\"ok\":false,\"error\":\"Invalid path or empty PDF bytes\"}", "application/json; charset=utf-8");
                    return;
                }

                // Serve static files from dist/
                string relPath = path.TrimStart('/');
                if (string.IsNullOrEmpty(relPath)) relPath = "index.html";
                string fullPath = Path.Combine(distDir, relPath.Replace('/', Path.DirectorySeparatorChar));

                if (!File.Exists(fullPath))
                {
                    res.StatusCode = 404;
                    res.Close();
                    return;
                }

                byte[] fileBytes = File.ReadAllBytes(fullPath);
                res.ContentType = GetMimeType(fullPath);
                res.ContentLength64 = fileBytes.Length;
                res.OutputStream.Write(fileBytes, 0, fileBytes.Length);
                res.OutputStream.Close();
            }
            catch
            {
                try { res.StatusCode = 500; res.Close(); } catch { }
            }
        }

        private static void WriteText(HttpListenerResponse res, string content, string mime)
        {
            byte[] data = Encoding.UTF8.GetBytes(content);
            res.ContentType = mime;
            res.ContentLength64 = data.Length;
            res.OutputStream.Write(data, 0, data.Length);
            res.OutputStream.Close();
        }

        private static string GetMimeType(string filePath)
        {
            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            switch (ext)
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js":
                case ".mjs": return "application/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".json": return "application/json; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                case ".ico": return "image/x-icon";
                case ".ttf": return "font/ttf";
                case ".otf": return "font/otf";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                case ".pfb": return "application/x-font-type1";
                case ".bcmap": return "application/octet-stream";
                case ".wasm": return "application/wasm";
                default: return "application/octet-stream";
            }
        }
    }
}
