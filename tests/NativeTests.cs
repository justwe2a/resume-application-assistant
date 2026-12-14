using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class NativeTests : HttpMessageHandler
{
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private string expectedKey;
    private string expectedUrl;
    private int calls;
    private HttpStatusCode status = HttpStatusCode.OK;

    private static void Require(bool valid, string label)
    {
        if (!valid) throw new Exception(label);
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage post, CancellationToken cancel)
    {
        calls++;
        Require(post.RequestUri.AbsoluteUri == expectedUrl, "URL mismatch");
        Require(post.Headers.Authorization.ToString() == "Bearer " + expectedKey, "Key mismatch");
        string body = await post.Content.ReadAsStringAsync();
        Require(body.Contains("资料") && !body.Contains(expectedKey), "Unexpected request body");
        Require(body.Contains("thinking") == (expectedKey == "DEEPSEEK_API_KEY"), "Wrong provider parameters");
        var result = new { choices = new[] { new { finish_reason = "stop", message = new { content = "{\"personal\":{}}" } } } };
        return new HttpResponseMessage(status) { Content = new StringContent(json.Serialize(result)) };
    }

    private void Run()
    {
        using (var client = new HttpClient(this))
        {
            Func<string, string> variables = name => name == "RESUME_AI_BASE_URL" ? "https://example.org/path/v1/" : name;
            foreach (var provider in new[] {
                new { id = "deepseek", key = "DEEPSEEK_API_KEY", url = "https://api.deepseek.com" },
                new { id = "openai", key = "OPENAI_API_KEY", url = "https://api.openai.com/v1" },
                new { id = "qwen", key = "DASHSCOPE_API_KEY", url = "https://dashscope.aliyuncs.com/compatible-mode/v1" },
                new { id = "compatible", key = "RESUME_AI_API_KEY", url = "https://example.org/path/v1" },
            })
            {
                expectedKey = provider.key;
                expectedUrl = provider.url + "/chat/completions";
                var request = new Host.Request { provider = provider.id, type = "check" };
                string destination = new Uri(provider.url).GetLeftPart(UriPartial.Authority);
                string check = json.Serialize(Host.Handle(request, variables, client));
                Require(check == json.Serialize(new { destination }), "Check must only expose the destination");
                request.type = "extract";
                request.system = "test";
                request.text = "资料";
                request.model = provider.id == "deepseek" ? "deepseek-flash" : "demo";
                request.destination = "https://unrelated.example";
                Require(json.Serialize(Host.Handle(request, variables, client)).Contains("error"), "Destination switch");
                request.destination = destination;
                var reply = json.Serialize(Host.Handle(request, variables, client));
                Require(reply.Contains("personal") && !reply.Contains(expectedKey), "Parsing successful response");
            }
            Require(calls == 4, "Unexpected requests");
            var test = new Host.Request { provider = "compatible", type = "extract", model = "test",
                system = "test", text = "资料", destination = "https://example.org" };
            status = HttpStatusCode.Unauthorized;
            Require(json.Serialize(Host.Handle(test, variables, client)).Contains("授权失败"), "API errors");
            Host.Handle(test, name => name == "RESUME_AI_BASE_URL" ? "http://example.org" : name, client);
            Host.Handle(test, name => name == "RESUME_AI_API_KEY" ? "" : variables(name), client);
            Require(calls == 5, "Invalid URL or missing key must prevent requests");
        }
    }
    public static void Main()
    {
        new NativeTests().Run();
        Console.WriteLine("OK");
    }
}
