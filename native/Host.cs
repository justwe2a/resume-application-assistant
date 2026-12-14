using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

// One process per sendNativeMessage. Only a framed JSON reply belongs on stdout.
internal static class Host
{
    private const int RequestLimit = 192 * 1024;
    private const int ReplyLimit = 1024 * 1024;
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

    internal sealed class Request
    {
        public string type { get; set; }
        public string provider { get; set; }
        public string model { get; set; }
        public string destination { get; set; }
        public string system { get; set; }
        public string text { get; set; }
    }

    private sealed class ApiResult { public Choice[] choices { get; set; } }
    private sealed class Choice
    {
        public string finish_reason { get; set; }
        public Message message { get; set; }
    }
    private sealed class Message { public string content { get; set; } }

    // Read current Windows values even if the browser was opened before the user changed a key.
    private static string Setting(string name)
    {
        return (Environment.GetEnvironmentVariable(name, EnvironmentVariableTarget.User)
            ?? Environment.GetEnvironmentVariable(name, EnvironmentVariableTarget.Machine) ?? "").Trim();
    }

    private static object Failure(string message) { return new { error = message }; }

    internal static object Handle(Request request, Func<string, string> setting, HttpClient client)
    {
        if (request == null || (request.type != "check" && request.type != "extract"))
            return Failure("无法识别请求，请更新 AI 助手。");

        // A request can only select a provider. It cannot specify a variable name or reroute its key.
        string keyName;
        string baseUrl;
        switch (request.provider)
        {
            case "deepseek":
                keyName = "DEEPSEEK_API_KEY";
                baseUrl = "https://api.deepseek.com";
                break;
            case "openai":
                keyName = "OPENAI_API_KEY";
                baseUrl = "https://api.openai.com/v1";
                break;
            case "qwen":
                keyName = "DASHSCOPE_API_KEY";
                baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
                break;
            case "compatible":
                keyName = "RESUME_AI_API_KEY";
                baseUrl = setting("RESUME_AI_BASE_URL").TrimEnd('/');
                break;
            default: return Failure("请选择支持的 AI 服务。");
        }

        Uri address;
        if (!Uri.TryCreate(baseUrl, UriKind.Absolute, out address) || address.Scheme != Uri.UriSchemeHttps
            || address.UserInfo.Length != 0 || address.Query.Length != 0 || address.Fragment.Length != 0
            || address.AbsolutePath.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
            return Failure("请将 RESUME_AI_BASE_URL 设为服务商的 HTTPS 基础地址，去掉 /chat/completions 和查询参数。");

        string apiKey = setting(keyName);
        if (String.IsNullOrWhiteSpace(apiKey)) return Failure("请在 Windows 用户环境变量中设置 " + keyName + "，再重新检测。");
        string destination = address.GetLeftPart(UriPartial.Authority);
        if (request.type == "check") return new { destination };
        if (request.destination != destination)
            return Failure("服务地址已变化，请返回重新确认发送目标。");
        if (String.IsNullOrWhiteSpace(request.text) || String.IsNullOrWhiteSpace(request.system)
            || String.IsNullOrWhiteSpace(request.model) || Regex.IsMatch(request.model, @"\s"))
            return Failure("请检查模型名称和待解析的文字。");
        if (request.provider == "deepseek" && request.model != "deepseek-flash" && request.model != "deepseek-v4-pro")
            return Failure("请选择支持的 DeepSeek 模型。");

        var body = new System.Collections.Generic.Dictionary<string, object> {
            { "model", request.model },
            { "messages", new[] {
                new { role = "system", content = request.system },
                new { role = "user", content = request.text }
            } }
        };
        if (request.provider == "deepseek")
        {
            body["thinking"] = new { type = "disabled" };
            body["response_format"] = new { type = "json_object" };
        }

        using (var post = new HttpRequestMessage(HttpMethod.Post, baseUrl + "/chat/completions"))
        {
            post.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            post.Content = new StringContent(Json.Serialize(body), Encoding.UTF8, "application/json");
            using (var response = client.SendAsync(post).GetAwaiter().GetResult())
            {
                if (!response.IsSuccessStatusCode)
                {
                    switch ((int)response.StatusCode)
                    {
                        case 401: case 403: return Failure("授权失败，请检查 " + keyName + " 和模型访问权限。");
                        case 402: return Failure("AI 服务账户余额不足。");
                        case 400: case 404: return Failure("请检查服务地址、模型名称及 Chat Completions 支持情况。");
                        case 429: return Failure("请求受限，请稍后重试或检查可用额度。");
                        default: return Failure("AI 服务返回 HTTP " + (int)response.StatusCode + "。");
                    }
                }
                string raw = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                var result = Json.Deserialize<ApiResult>(raw);
                var answer = result != null && result.choices != null && result.choices.Length > 0 ? result.choices[0] : null;
                if (answer == null || answer.finish_reason != "stop" || answer.message == null
                    || String.IsNullOrWhiteSpace(answer.message.content))
                    return Failure("AI 返回的草稿不完整，请缩短文字重试或使用本地解析。");
                if (answer.message.content.Contains(apiKey)) return Failure("服务返回了异常内容，请检查服务设置。");
                return new { content = answer.message.content };
            }
        }
    }

    private static object ReadMessage()
    {
        using (var reader = new BinaryReader(Console.OpenStandardInput()))
        {
            int size = reader.ReadInt32();
            if (size < 1 || size > RequestLimit) return Failure("文本过长，请选择相关段落后再解析。");
            var bytes = reader.ReadBytes(size);
            if (bytes.Length != size) return Failure("未能读取完整请求。");
            var request = Json.Deserialize<Request>(Encoding.UTF8.GetString(bytes));
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
            {
                client.Timeout = TimeSpan.FromSeconds(60);
                return Handle(request, Setting, client);
            }
        }
    }

    public static int Main(string[] args)
    {
        if (args.Length == 0 || args[0] == "--install" || args[0] == "--uninstall") return Setup.Run(args);
        if (!Regex.IsMatch(args[0], @"^chrome-extension://[a-p]{32}/$")) return 1;
        object reply;
        try { reply = ReadMessage(); }
        catch (TaskCanceledException) { reply = Failure("AI 请求超时，请缩短文字或稍后再试。"); }
        catch (HttpRequestException) { reply = Failure("无法连接 AI 服务，请检查网络或使用本地解析。"); }
        catch (Exception) { reply = Failure("AI 请求或响应格式异常，请检查服务设置。"); }
        byte[] data = Encoding.UTF8.GetBytes(Json.Serialize(reply));
        if (data.Length > ReplyLimit) data = Encoding.UTF8.GetBytes(Json.Serialize(Failure("草稿过长，请分段解析。")));
        using (var writer = new BinaryWriter(Console.OpenStandardOutput()))
        {
            writer.Write(data.Length);
            writer.Write(data);
        }
        return 0;
    }
}
