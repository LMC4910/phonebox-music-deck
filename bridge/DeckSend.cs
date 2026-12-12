// Compile as a Windows GUI application. Neither mode creates a window.
using System;
using System.IO;
using System.IO.Pipes;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;

internal static class DeckSend {
    static readonly string Local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
    static readonly SecurityIdentifier User = WindowsIdentity.GetCurrent().User;
    static string PipeName() {
        using (var hash = SHA256.Create()) {
            var key = User.Value + "|" + Local.ToUpperInvariant();
            return "PhoneBoxMusicDeck.v4." + BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(key)), 0, 12);
        }
    }
    static long Now() { return DateTime.UtcNow.Ticks / 10000 - 62135596800000L; }

    static bool Valid(long token) {
        long rev = token / 16384, op = token % 16384 / 1024, arg = token % 1024;
        if (rev < 1 || rev > 30000000) return false;
        switch (op) {
            case 1: return arg <= 1;
            case 2: case 3: case 5: case 6: case 11: return arg == 0;
            case 4: case 7: return arg <= 100;
            case 8: case 9: return arg < 30;
            case 10: return arg / 32 < 30 && arg % 32 < 30 && arg / 32 != arg % 32;
            default: return false;
        }
    }

    // Keep one inbound pipe open for the lifetime of the Chrome host.
    static int Listen() {
        var acl = new PipeSecurity();
        acl.SetAccessRuleProtection(true, false);
        acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid, null),
            PipeAccessRights.FullControl, AccessControlType.Deny));
        acl.AddAccessRule(new PipeAccessRule(User, PipeAccessRights.FullControl, AccessControlType.Allow));
        using (var pipe = new NamedPipeServerStream(PipeName(), PipeDirection.In, 1,
                PipeTransmissionMode.Message, PipeOptions.Asynchronous, 64, 64, acl)) {
            // EOF on the parent's dedicated stdin handle also covers an abrupt host exit.
            var monitor = new Thread(() => { Console.OpenStandardInput().ReadByte(); Environment.Exit(0); });
            monitor.IsBackground = true;
            monitor.Start();
            var output = new StreamWriter(Console.OpenStandardOutput(), Encoding.ASCII);
            output.AutoFlush = true;
            output.WriteLine("ready");
            while (true) {
                pipe.WaitForConnection();
                try {
                    var bytes = new byte[17];
                    var read = pipe.ReadAsync(bytes, 0, bytes.Length);
                    if (!read.Wait(500)) return 2; // parent restarts a stalled listener
                    if (read.Result != 16 || !pipe.IsMessageComplete) continue;
                    long token = BitConverter.ToInt64(bytes, 0);
                    long sent = BitConverter.ToInt64(bytes, 8);
                    if (Valid(token) && sent <= Now() && Now() - sent < 7000)
                        output.WriteLine(String.Format(CultureInfo.InvariantCulture, "{0} {1}", token, sent));
                } catch (IOException) {
                    // A sender can disappear before writing.
                } finally {
                    pipe.Disconnect();
                }
            }
        }
    }

    static int Send(long token) {
        using (var pipe = new NamedPipeClientStream(".", PipeName(), PipeDirection.Out,
                PipeOptions.None, TokenImpersonationLevel.Identification)) {
            try { pipe.Connect(60); }
            catch (TimeoutException) { return Legacy(token); }
            // Never retry after writing. Delivery may already have succeeded.
            byte[] bytes = new byte[16];
            BitConverter.GetBytes(token).CopyTo(bytes, 0);
            BitConverter.GetBytes(Now()).CopyTo(bytes, 8);
            pipe.Write(bytes, 0, bytes.Length);
            return 0;
        }
    }

    // Until Chrome reloads, a v0.2/v0.3 host can only read the original single slot.
    [DllImport("winsqlite3.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int sqlite3_open16(string path, out IntPtr db);
    [DllImport("winsqlite3.dll")] static extern int sqlite3_exec(IntPtr db, string sql, IntPtr cb, IntPtr arg, IntPtr err);
    [DllImport("winsqlite3.dll")] static extern int sqlite3_changes(IntPtr db);
    [DllImport("winsqlite3.dll")] static extern int sqlite3_close(IntPtr db);
    static int Legacy(long token) {
        string file = Path.Combine(Local, "PhoneBoxMusicDeck", "commands.sqlite3");
        if (!File.Exists(file)) return 1;
        IntPtr db = IntPtr.Zero;
        try {
            if (sqlite3_open16(file, out db) != 0) return 1;
            var sql = String.Format(CultureInfo.InvariantCulture,
                "PRAGMA busy_timeout=300; BEGIN IMMEDIATE; DELETE FROM cmd WHERE expires<={0}/1000.0;" +
                "INSERT OR IGNORE INTO cmd VALUES(1,{1},{0}/1000.0+7); COMMIT;", Now(), token);
            return sqlite3_exec(db, sql, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero) == 0 && sqlite3_changes(db) == 1 ? 0 : 1;
        } finally {
            if (db != IntPtr.Zero) sqlite3_close(db);
        }
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--listen") return Listen();
            long token;
            if (args.Length != 2 || args[0] != "--command" || args[1].Length > 12 ||
                !Int64.TryParse(args[1], NumberStyles.None, CultureInfo.InvariantCulture, out token) || !Valid(token)) return 1;
            return Send(token);
        } catch (Exception) { return 1; }
    }
}
