using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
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
        private const string HOST_HEADER = "127.0.0.1:45787";
        private const string ORIGIN_VALUE = "http://127.0.0.1:45787";
        private const string TOKEN_HEADER = "X-UTS-Token";
        private const long MAX_SAVE_BYTES = 1024L * 1024L * 1024L;

        // Random per-run secret. It is only ever placed inside index.html served to the app window
        // (and into a file in the user's private LocalAppData folder for a second host process).
        // Every /api/* request must present it, so a web page the user visits in another tab cannot
        // drive the host: browsers do not let it read index.html, and a custom header forces a CORS
        // preflight that the host refuses.
        private static string sessionToken = null;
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
                        string token = ReadTokenFile();
                        using (var wc = new WebClient())
                        {
                            wc.Encoding = Encoding.UTF8;
                            if (token != null) wc.Headers.Add(TOKEN_HEADER, token);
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

            sessionToken = CreateToken();
            WriteTokenFile(sessionToken);

            if (candidateFile != null && IsPdfPath(candidateFile))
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

            DeleteTokenFile();
        }

        // ---- security helpers -------------------------------------------------

        private static string CreateToken()
        {
            byte[] bytes = new byte[32];
            using (var rng = new RNGCryptoServiceProvider())
            {
                rng.GetBytes(bytes);
            }
            StringBuilder sb = new StringBuilder(bytes.Length * 2);
            foreach (byte b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }

        private static string TokenFilePath()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "UtsPdfStudio");
            return Path.Combine(dir, "host.token");
        }

        private static void WriteTokenFile(string token)
        {
            try
            {
                string path = TokenFilePath();
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, token, Encoding.ASCII);
            }
            catch { }
        }

        private static string ReadTokenFile()
        {
            try
            {
                string path = TokenFilePath();
                if (File.Exists(path)) return File.ReadAllText(path, Encoding.ASCII).Trim();
            }
            catch { }
            return null;
        }

        private static void DeleteTokenFile()
        {
            try { File.Delete(TokenFilePath()); } catch { }
        }

        private static bool IsPdfPath(string path)
        {
            return !string.IsNullOrWhiteSpace(path) &&
                   path.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) &&
                   File.Exists(path);
        }

        // Constant-time comparison so the token cannot be guessed byte by byte.
        private static bool TokenMatches(string presented)
        {
            if (sessionToken == null || presented == null || presented.Length != sessionToken.Length) return false;
            int diff = 0;
            for (int i = 0; i < sessionToken.Length; i++) diff |= sessionToken[i] ^ presented[i];
            return diff == 0;
        }

        // Only the app window itself may talk to the host: the Host header must be exactly our
        // loopback address (stops DNS rebinding) and an Origin header, when present, must be ours.
        private static bool IsTrustedOrigin(HttpListenerRequest req)
        {
            string host = req.Headers["Host"];
            if (host == null || !string.Equals(host, HOST_HEADER, StringComparison.OrdinalIgnoreCase)) return false;
            string origin = req.Headers["Origin"];
            if (origin != null && !string.Equals(origin, ORIGIN_VALUE, StringComparison.OrdinalIgnoreCase)) return false;
            return true;
        }

        private static bool WasOpenedThroughHost(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) return false;
            string full;
            try { full = Path.GetFullPath(path); } catch { return false; }
            lock (syncLock)
            {
                foreach (var item in pendingFiles)
                {
                    if (string.Equals(item.FullPath, full, StringComparison.OrdinalIgnoreCase)) return true;
                }
            }
            return false;
        }

        private static bool LooksLikePdf(byte[] data)
        {
            return data != null && data.Length > 8 &&
                   data[0] == 0x25 && data[1] == 0x50 && data[2] == 0x44 && data[3] == 0x46 && data[4] == 0x2D;
        }

        // A complete PDF ends with %%EOF (followed by at most a little whitespace): a body that was cut off
        // somewhere on the way must never replace a good file.
        private static bool HasPdfEndMarker(byte[] data)
        {
            if (data == null) return false;
            byte[] marker = { 0x25, 0x25, 0x45, 0x4F, 0x46 }; // %%EOF
            int start = Math.Max(0, data.Length - 1024);
            for (int i = data.Length - marker.Length; i >= start; i--)
            {
                bool match = true;
                for (int j = 0; j < marker.Length; j++)
                {
                    if (data[i + j] != marker[j]) { match = false; break; }
                }
                if (match) return true;
            }
            return false;
        }

        // Write next to the target first, then swap, so a crash or full disk never leaves a half-written original.
        private static void WriteFileAtomically(string target, byte[] data)
        {
            string dir = Path.GetDirectoryName(target);
            string tmp = Path.Combine(dir, "." + Path.GetFileName(target) + "." + Guid.NewGuid().ToString("N") + ".uts-tmp");
            try
            {
                using (var fs = new FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    fs.Write(data, 0, data.Length);
                    fs.Flush();
                }
                // Read the size back before the original is replaced: a short write must not win.
                if (new FileInfo(tmp).Length != data.Length)
                {
                    throw new IOException("The temporary file has an unexpected size; the original was not changed");
                }
                if (File.Exists(target))
                {
                    File.Replace(tmp, target, null);
                }
                else
                {
                    File.Move(tmp, target);
                }
            }
            finally
            {
                try { if (File.Exists(tmp)) File.Delete(tmp); } catch { }
            }
        }

        private static void Reject(HttpListenerResponse res, int status, string message)
        {
            try
            {
                res.StatusCode = status;
                WriteText(res, "{\"ok\":false,\"error\":\"" + message + "\"}", "application/json; charset=utf-8");
            }
            catch { try { res.Close(); } catch { } }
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

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch
            {
                // No browser could be started; the host keeps running and exits on its own after the idle timeout.
            }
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
            res.Headers.Add("X-Content-Type-Options", "nosniff");
            res.Headers.Add("X-Frame-Options", "DENY");
            res.Headers.Add("Referrer-Policy", "no-referrer");
            // No Access-Control-* headers on purpose: nothing outside this origin may read a response.

            if (!IsTrustedOrigin(ctx.Request))
            {
                Reject(res, 403, "Forbidden origin");
                return;
            }

            if (ctx.Request.HttpMethod != "GET" && ctx.Request.HttpMethod != "POST")
            {
                // Includes CORS preflight (OPTIONS): refused, so browsers never allow cross-site calls.
                Reject(res, 405, "Method not allowed");
                return;
            }

            bool isApi = path.StartsWith("/api/", StringComparison.Ordinal);
            if (isApi && !TokenMatches(ctx.Request.Headers[TOKEN_HEADER]))
            {
                Reject(res, 403, "Missing or invalid token");
                return;
            }

            try
            {
                if (path == "/api/enqueue-file")
                {
                    string fPath = ctx.Request.QueryString["path"];
                    if (!IsPdfPath(fPath))
                    {
                        Reject(res, 400, "Only existing .pdf files can be opened");
                        return;
                    }
                    EnqueueFileInternal(Path.GetFullPath(fPath));
                    double idle = (DateTime.UtcNow - lastHeartbeat).TotalSeconds;
                    if (!hasConnectedOnce || idle > 2.2)
                    {
                        LaunchAppWindow("http://127.0.0.1:" + PORT + "/");
                    }
                    WriteText(res, "{\"ok\":true}", "application/json; charset=utf-8");
                    return;
                }

                // Update heartbeat only for authenticated requests coming from the open app window
                if (isApi)
                {
                    lastHeartbeat = DateTime.UtcNow;
                    hasConnectedOnce = true;
                }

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
                    // Only a file that was opened through this host in this session may be overwritten.
                    if (!WasOpenedThroughHost(targetPath) || !targetPath.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase))
                    {
                        Reject(res, 403, "This file was not opened through the app");
                        return;
                    }
                    if (ctx.Request.ContentLength64 > MAX_SAVE_BYTES)
                    {
                        Reject(res, 413, "File too large");
                        return;
                    }
                    byte[] bodyBytes = ReadRequestBody(ctx.Request);
                    if (!LooksLikePdf(bodyBytes))
                    {
                        Reject(res, 400, "Body is not a PDF");
                        return;
                    }
                    if (!HasPdfEndMarker(bodyBytes))
                    {
                        Reject(res, 400, "PDF is incomplete (no end-of-file marker)");
                        return;
                    }
                    string fullTarget = Path.GetFullPath(targetPath);
                    WriteFileAtomically(fullTarget, bodyBytes);
                    WriteText(res, "{\"ok\":true,\"savedPath\":\"" + EscapeJson(fullTarget) + "\"}", "application/json; charset=utf-8");
                    return;
                }

                // Serve static files from dist/
                string relPath = path.TrimStart('/');
                if (string.IsNullOrEmpty(relPath)) relPath = "index.html";
                string distRoot = Path.GetFullPath(distDir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                string fullPath = Path.GetFullPath(Path.Combine(distDir, relPath.Replace('/', Path.DirectorySeparatorChar)));

                // Never serve anything outside dist/ (blocks ..\ and encoded-slash tricks).
                if (!fullPath.StartsWith(distRoot, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
                {
                    res.StatusCode = 404;
                    res.Close();
                    return;
                }

                byte[] fileBytes = File.ReadAllBytes(fullPath);
                if (string.Equals(Path.GetFileName(fullPath), "index.html", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(Path.GetFullPath(distDir).TrimEnd(Path.DirectorySeparatorChar), Path.GetDirectoryName(fullPath), StringComparison.OrdinalIgnoreCase))
                {
                    string html = Encoding.UTF8.GetString(fileBytes);
                    string meta = "<meta name=\"uts-host-token\" content=\"" + sessionToken + "\" />";
                    int headEnd = html.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
                    html = headEnd >= 0 ? html.Insert(headEnd, meta) : meta + html;
                    fileBytes = Encoding.UTF8.GetBytes(html);
                }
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
