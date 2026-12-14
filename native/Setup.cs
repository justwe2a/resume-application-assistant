using System;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup
{
    private const string Name = "cn.resume_assistant.ai";
    private const string Title = "网申简历助手 · AI 解析";

    // For unpacked extensions without a manifest key Chromium hashes the absolute native path.
    private static string ExtensionId(string directory)
    {
        string path = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar);
        if (path.Length > 1 && path[1] == ':') path = Char.ToUpperInvariant(path[0]) + path.Substring(1);
        var manifest = Path.Combine(path, "manifest.json");
        var info = new JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string, object>>(
            File.ReadAllText(manifest));
        if (!info.ContainsKey("name") || (string)info["name"] != "网申简历助手" || info.ContainsKey("key"))
            throw new InvalidDataException("请指定网申简历助手的原始扩展目录。");
        using (var sha = SHA256.Create())
        {
            byte[] bytes = sha.ComputeHash(Encoding.Unicode.GetBytes(path));
            var id = new StringBuilder();
            for (int i = 0; i < 16; ++i)
            {
                id.Append((char)('a' + (bytes[i] >> 4)));
                id.Append((char)('a' + (bytes[i] & 15)));
            }
            return id.ToString();
        }
    }

    private static void Register(string browser, string directory, bool remove)
    {
        if (browser != "chrome" && browser != "edge") throw new ArgumentException("请选择 Chrome 或 Edge。");
        var branch = browser == "chrome" ? @"Google\Chrome" : @"Microsoft\Edge";
        string registryPath = @"Software\" + branch + @"\NativeMessagingHosts\" + Name;
        string executable = Assembly.GetExecutingAssembly().Location;
        string file = Path.Combine(Path.GetDirectoryName(executable), Name + "." + browser + ".json");
        if (remove)
        {
            using (var existing = Registry.CurrentUser.OpenSubKey(registryPath))
                if (existing == null || !String.Equals(existing.GetValue("") as string, file, StringComparison.OrdinalIgnoreCase)) return;
            Registry.CurrentUser.DeleteSubKey(registryPath);
            File.Delete(file);
            return;
        }
        var manifest = new {
            name = Name, description = "Resume assistant AI import", path = executable, type = "stdio",
            allowed_origins = new[] { "chrome-extension://" + ExtensionId(directory) + "/" }
        };
        string pending = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(pending, new JavaScriptSerializer().Serialize(manifest), new UTF8Encoding(false));
            if (File.Exists(file)) File.Replace(pending, file, null);
            else File.Move(pending, file);
            using (var key = Registry.CurrentUser.CreateSubKey(registryPath))
                key.SetValue("", file, RegistryValueKind.String);
        }
        finally { File.Delete(pending); }
    }

    internal static int Run(string[] args)
    {
        bool interactive = args.Length == 0;
        try
        {
            if (interactive)
            {
                string extension = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "extension");
                var choice = MessageBox.Show("为同一目录下的 extension 启用 AI 解析。\n\n点「是」选择 Chrome，点「否」选择 Edge。",
                    Title, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (choice == DialogResult.Cancel) return 0;
                Register(choice == DialogResult.Yes ? "chrome" : "edge", extension, false);
                MessageBox.Show("已启用。打开求职档案，在「AI 设置」中查看密钥状态。", Title);
            }
            else if (args.Length == 3 && args[0] == "--install") Register(args[1], args[2], false);
            else if (args.Length == 2 && args[0] == "--uninstall") Register(args[1], null, true);
            else return 1;
            return 0;
        }
        catch (Exception e)
        {
            if (interactive) MessageBox.Show("未能完成设置。\n" + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(e.Message);
            return 1;
        }
    }
}
