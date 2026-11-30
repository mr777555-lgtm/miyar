using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Miyaar")]
[assembly: AssemblyProduct("Miyaar")]
[assembly: AssemblyDescription("Local accounting and POS launcher - test readiness only")]
[assembly: AssemblyVersion("0.1.0.0")]
[assembly: AssemblyFileVersion("0.1.0.0")]

internal static class MiyaarLauncher
{
    private static int exitCode = 0;
    private static string failure = null;

    private static void Usage()
    {
        Console.WriteLine("Usage: miyar.exe [start|--stop|--help]");
        Console.WriteLine("  start    Start PostgreSQL, the app and the pump sizing tool (default).");
        Console.WriteLine("  --stop   Stop the app and pump sizing tool. PostgreSQL keeps running.");
        Console.WriteLine("  --help   Show this message.");
    }

    private static void Log(string message)
    {
        try
        {
            string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string runtime = Path.Combine(root, "runtime");
            Directory.CreateDirectory(runtime);
            File.AppendAllText(
                Path.Combine(runtime, "launcher.log"),
                DateTime.Now.ToString("s") + " " + message + Environment.NewLine);
        }
        catch
        {
            // Logging must never prevent the app from starting.
        }
    }

    private static void ShowError(string message)
    {
        Log("ERROR " + message);
        try
        {
            MessageBox.Show(message, "مِعْيار", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        catch
        {
            Console.Error.WriteLine(message);
        }
    }

    /** كل العمليات مخفية: لا تظهر وحدة تحكم للسيرفر قبل المتصفح. */
    private static void RunScript(string scriptPath, string mode)
    {
        // يمنع start-miyaar.cmd من إعادة تشغيل المشغّل عندما يُستدعى من هنا،
        // ويسمح له في المقابل بتحويل أي تشغيل مباشر إليه بلا نافذة سيرفر.
        Environment.SetEnvironmentVariable("MIYAR_FROM_LAUNCHER", "1");
        Log("Launcher (" + mode + ") root=" + Path.GetDirectoryName(scriptPath));

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe";
        psi.Arguments = "/c \"" + scriptPath + "\"";
        psi.WorkingDirectory = Path.GetDirectoryName(scriptPath);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WindowStyle = ProcessWindowStyle.Hidden;

        using (Process process = Process.Start(psi))
        {
            if (process == null) throw new InvalidOperationException("Could not start " + scriptPath);
            process.WaitForExit();
            exitCode = process.ExitCode;
            Log("Launcher (" + mode + ") finished with " + exitCode);
        }
    }

    /** نافذة التطبيق التي يراها المستخدم أثناء الإقلاع، بدل نافذة السيرفر. */
    private static Form BuildSplash()
    {
        Form form = new Form();
        form.Text = "مِعْيار";
        form.Size = new Size(460, 190);
        form.StartPosition = FormStartPosition.CenterScreen;
        form.FormBorderStyle = FormBorderStyle.FixedDialog;
        form.MaximizeBox = false;
        form.MinimizeBox = false;
        form.BackColor = Color.White;
        form.RightToLeft = RightToLeft.Yes;
        form.RightToLeftLayout = true;

        Label title = new Label();
        title.Text = "مِعْيار";
        title.Dock = DockStyle.Top;
        title.Height = 62;
        title.Font = new Font("Tahoma", 22, FontStyle.Bold);
        title.ForeColor = Color.FromArgb(15, 27, 38);
        title.TextAlign = ContentAlignment.MiddleCenter;
        form.Controls.Add(title);

        Label message = new Label();
        message.Text = "جارٍ تجهيز التطبيق وفتح المتصفح...";
        message.Dock = DockStyle.Top;
        message.Height = 38;
        message.Font = new Font("Tahoma", 11);
        message.TextAlign = ContentAlignment.MiddleCenter;
        form.Controls.Add(message);

        Label note = new Label();
        note.Text = "جاهزية للاختبار — غير معتمد رسمياً";
        note.Dock = DockStyle.Bottom;
        note.Height = 26;
        note.Font = new Font("Tahoma", 8);
        note.ForeColor = Color.Gray;
        note.TextAlign = ContentAlignment.MiddleCenter;
        form.Controls.Add(note);

        ProgressBar bar = new ProgressBar();
        bar.Style = ProgressBarStyle.Marquee;
        bar.MarqueeAnimationSpeed = 30;
        bar.Dock = DockStyle.Bottom;
        bar.Height = 16;
        form.Controls.Add(bar);

        return form;
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string mode = args.Length == 0 ? "start" : args[0];
        if (mode == "--help" || mode == "-h" || mode == "/?")
        {
            Usage();
            return 0;
        }

        string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string scriptPath;
        if (mode == "start")
        {
            scriptPath = Path.Combine(root, "scripts", "start-miyaar.cmd");
        }
        else if (mode == "--stop" || mode == "stop")
        {
            scriptPath = Path.Combine(root, "scripts", "stop-miyaar.cmd");
        }
        else
        {
            Console.Error.WriteLine("Unknown argument: " + mode);
            Usage();
            return 2;
        }

        if (!File.Exists(scriptPath))
        {
            ShowError("Missing script: " + scriptPath);
            return 3;
        }

        // الإيقاف عملية خلفية بلا واجهة.
        if (mode != "start")
        {
            try
            {
                RunScript(scriptPath, mode);
            }
            catch (Exception ex)
            {
                ShowError("Launch failed: " + ex.Message);
                return 4;
            }
            return exitCode;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (Form splash = BuildSplash())
        {
            Thread worker = new Thread(delegate()
            {
                try
                {
                    RunScript(scriptPath, mode);
                }
                catch (Exception ex)
                {
                    failure = "Launch failed: " + ex.Message;
                    exitCode = 4;
                }
                try
                {
                    if (!splash.IsDisposed && splash.IsHandleCreated)
                    {
                        splash.BeginInvoke(new Action(() => splash.Close()));
                    }
                }
                catch
                {
                    // النافذة أُغلقت بالفعل.
                }
            });
            worker.IsBackground = true;
            splash.Shown += delegate(object sender, EventArgs e) { worker.Start(); };
            Application.Run(splash);
        }

        if (failure != null) ShowError(failure);
        return exitCode;
    }
}
