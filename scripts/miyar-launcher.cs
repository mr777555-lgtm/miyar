using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;

[assembly: AssemblyTitle("Miyaar")]
[assembly: AssemblyProduct("Miyaar")]
[assembly: AssemblyDescription("Local accounting and POS launcher - test readiness only")]
[assembly: AssemblyVersion("0.1.0.0")]
[assembly: AssemblyFileVersion("0.1.0.0")]

internal static class MiyaarLauncher
{
    private static void Usage()
    {
        Console.WriteLine("Usage: miyar.exe [start|--stop|--help]");
        Console.WriteLine("  start    Start PostgreSQL, the app and the pump sizing tool (default).");
        Console.WriteLine("  --stop   Stop the app and pump sizing tool. PostgreSQL keeps running.");
        Console.WriteLine("  --help   Show this message.");
    }

    private static int Main(string[] args)
    {
        string mode = args.Length == 0 ? "start" : args[0];
        if (mode == "--help" || mode == "-h" || mode == "/?")
        {
            Usage();
            return 0;
        }

        string script;
        if (mode == "start")
        {
            script = "start-miyaar.cmd";
        }
        else if (mode == "--stop" || mode == "stop")
        {
            script = "stop-miyaar.cmd";
        }
        else
        {
            Console.Error.WriteLine("Unknown argument: " + mode);
            Usage();
            return 2;
        }

        string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        string scripts = Path.Combine(root, "scripts");
        string scriptPath = Path.Combine(scripts, script);
        if (!File.Exists(scriptPath))
        {
            Console.Error.WriteLine("Missing script: " + scriptPath);
            return 3;
        }

        Console.WriteLine("MIYAAR launcher (" + mode + ")");
        Console.WriteLine("Root: " + root);

        var psi = new ProcessStartInfo();
        psi.FileName = Environment.GetEnvironmentVariable("ComSpec") ?? "cmd.exe";
        psi.Arguments = "/c \"\"" + scriptPath + "\"\"";
        psi.WorkingDirectory = scripts;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = false;

        using (Process process = Process.Start(psi))
        {
            if (process == null)
            {
                Console.Error.WriteLine("Could not start " + scriptPath);
                return 4;
            }
            process.WaitForExit();
            return process.ExitCode;
        }
    }
}
