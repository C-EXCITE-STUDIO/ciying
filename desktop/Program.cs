using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("詞映")]
[assembly: AssemblyProduct("詞映")]
[assembly: AssemblyVersion("1.3.5.0")]

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        AppDomain.CurrentDomain.AssemblyResolve += LoadEmbeddedAssembly;
        Run();
    }

    private static Assembly LoadEmbeddedAssembly(object sender, ResolveEventArgs args)
    {
        string name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.WinForms" && name != "Microsoft.Web.WebView2.Core") return null;
        return Assembly.Load(Resources.Bytes(name + ".dll"));
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Run()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new DesktopWindow());
    }
}

internal static class Resources
{
    internal static Stream Open(string name)
    {
        Stream stream = typeof(Resources).Assembly.GetManifestResourceStream(name);
        if (stream == null) throw new InvalidOperationException("缺少內建資源 " + name);
        return stream;
    }

    internal static byte[] Bytes(string name)
    {
        using (Stream source = Open(name))
        using (var target = new MemoryStream())
        {
            source.CopyTo(target);
            return target.ToArray();
        }
    }
}

internal sealed class DesktopWindow : Form
{
    private const string Origin = "https://ciying.app.invalid";
    private const string Page = Origin + "/index.html";
    private readonly WebView2 view = new WebView2();
    private readonly Label loading = new Label();
    private readonly DesktopServices services = new DesktopServices();
    private CoreWebView2Environment environment;
    private string dataDirectory;

    internal DesktopWindow()
    {
        Text = "詞映";
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(480, 500);
        Rectangle screen = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1160, screen.Width), Math.Min(960, screen.Height));
        BackColor = Color.FromArgb(243, 244, 238);
        view.Dock = DockStyle.Fill;
        loading.Dock = DockStyle.Fill;
        loading.Text = "正在開啟詞映…";
        loading.TextAlign = ContentAlignment.MiddleCenter;
        Controls.Add(view);
        Controls.Add(loading);
        loading.BringToFront();
        Shown += Initialize;
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            dataDirectory = Environment.GetEnvironmentVariable("CIYING_DATA_DIR");
            if (String.IsNullOrWhiteSpace(dataDirectory))
                dataDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Ciying");
            CoreWebView2Environment.SetLoaderDllFolderPath(ExtractLoader(dataDirectory));
            environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDirectory, "WebView2"));
            await view.EnsureCoreWebView2Async(environment);
            CoreWebView2 core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsWebMessageEnabled = false;
            core.AddWebResourceRequestedFilter(Origin + "/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += ServiceRequest;
            core.NavigationStarting += (s, e) => { e.Cancel = !String.Equals(e.Uri, Page, StringComparison.OrdinalIgnoreCase); };
            core.NewWindowRequested += (s, e) => { e.Handled = true; };
            core.DownloadStarting += SaveProject;
            core.NavigationCompleted += (s, e) =>
            {
                loading.Visible = !e.IsSuccess;
                if (!e.IsSuccess) ShowStartupError("無法載入詞映介面。", e.WebErrorStatus.ToString());
            };
            core.Navigate(Page);
        }
        catch (WebView2RuntimeNotFoundException error)
        {
            ShowStartupError("需要安裝 Microsoft Edge WebView2 Runtime，才能開啟詞映。", error.ToString());
        }
        catch (Exception error)
        {
            ShowStartupError("詞映未能啟動。請關閉視窗後再試。", error.ToString());
        }
    }

    private static string ExtractLoader(string dataDirectory)
    {
        byte[] bytes = Resources.Bytes("WebView2Loader.dll");
        string hash;
        using (var sha = SHA256.Create())
            hash = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        string directory = Path.Combine(dataDirectory, "Runtime", hash.Substring(0, 16));
        Directory.CreateDirectory(directory);
        string path = Path.Combine(directory, "WebView2Loader.dll");
        if (File.Exists(path))
        {
            if (bytes.SequenceEqual(File.ReadAllBytes(path))) return directory;
            throw new InvalidDataException("WebView2 載入元件已損毀。");
        }

        string pending = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            File.WriteAllBytes(pending, bytes);
            try { File.Move(pending, path); }
            catch (IOException)
            {
                if (!File.Exists(path) || !bytes.SequenceEqual(File.ReadAllBytes(path))) throw;
            }
        }
        finally { File.Delete(pending); }
        return directory;
    }

    private void ShowStartupError(string message, string details)
    {
        loading.Text = message;
        loading.Visible = true;
        loading.BringToFront();
        if (!String.IsNullOrEmpty(dataDirectory))
        {
            try { File.WriteAllText(Path.Combine(dataDirectory, "startup-error.txt"), details); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    private async void ServiceRequest(object sender, CoreWebView2WebResourceRequestedEventArgs args)
    {
        using (CoreWebView2Deferral deferral = args.GetDeferral())
        {
            var uri = new Uri(args.Request.Uri);
            LocalResponse response;
            try
            {
                if (args.Request.Method == "POST" && uri.AbsolutePath == "/api/open-project")
                    response = await PickProject();
                else
                    response = await services.Respond(args.Request.Method, uri.AbsolutePath, args.Request.Content);
            }
            catch (Exception)
            {
                response = LocalResponse.Error(500, "詞映無法完成這項操作。");
            }

            if (IsDisposed)
            {
                response.Body.Dispose();
                return;
            }
            args.Response = environment.CreateWebResourceResponse(response.Body, response.Status, response.Reason, response.Headers);
        }
    }

    private async Task<LocalResponse> PickProject()
    {
        await Task.Yield();
        if (IsDisposed) return new LocalResponse(204, "text/plain", new MemoryStream());
        using (var dialog = new OpenFileDialog())
        {
            dialog.Title = "開啟詞映對照檔";
            dialog.Filter = "詞映對照檔 (*.prompt-map.json)|*.prompt-map.json|JSON 檔案 (*.json)|*.json";
            dialog.InitialDirectory = CaseStorage.Prepare();
            if (dialog.ShowDialog(this) != DialogResult.OK)
                return new LocalResponse(204, "text/plain", new MemoryStream());
            return await CaseStorage.ReadCase(dialog.FileName);
        }
    }

    private async void SaveProject(object sender, CoreWebView2DownloadStartingEventArgs args)
    {
        args.Handled = true;
        if (!args.DownloadOperation.Uri.StartsWith("blob:" + Origin + "/", StringComparison.OrdinalIgnoreCase))
        {
            args.Cancel = true;
            return;
        }
        using (CoreWebView2Deferral deferral = args.GetDeferral())
        {
            // Show the dialog after the WebView2 callback returns to the message loop.
            await Task.Yield();
            if (IsDisposed)
            {
                args.Cancel = true;
                return;
            }
            using (var dialog = new SaveFileDialog())
            {
                dialog.Title = "儲存詞映對照檔";
                dialog.Filter = "詞映對照檔 (*.prompt-map.json)|*.prompt-map.json";
                dialog.DefaultExt = "prompt-map.json";
                dialog.InitialDirectory = CaseStorage.Prepare();
                dialog.FileName = Path.GetFileName(args.ResultFilePath);
                if (dialog.ShowDialog(this) == DialogResult.OK) args.ResultFilePath = dialog.FileName;
                else args.Cancel = true;
            }
        }
    }
}
