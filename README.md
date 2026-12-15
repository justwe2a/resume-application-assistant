# 网申简历助手

在 Chrome 或 Edge 中维护一份求职档案，投递时一键填写当前页面。**导入、审核和填表都可以在本地完成。** 需要 AI 辅助解析时，可在 Windows 上连接自己的模型服务。

[从源码安装](#从源码安装) · [用试用简历体验](#用试用简历体验) · [可选的 AI 解析](#可选的-ai-解析) · [设计方案](网申简历助手设计方案.md)

<table>
<tr><th width="76%">对照原记录审核项目更新</th><th width="24%">在侧栏定位待处理项</th></tr>
<tr>
<td valign="top"><img src="docs/images/review.png" alt="课程提醒工具从 v1 更新至 v2，逐项对比已有值和导入值"></td>
<td valign="top"><img src="docs/images/side-panel.png" alt="示例网申页已填写 25 项，到岗时间和隐私协议留给本人处理"></td>
</tr>
</table>

截图使用合成简历和示例网申表，填写数量和耗时取决于页面与档案内容。

## 能做什么

- **简历导入与审核**　读取带文字层的 PDF、DOCX、TXT 或粘贴的文字。核对原文和建议变化，再保存选中的字段。
- **持续更新同一段经历**　实习和项目可以关联。导入新版简历时，可更新原记录、新建或跳过，也能单独补充、编辑或删除一条经历。
- **按岗位选择论文和技能**　论文按篇、技能按条审核，旧档案中的整段文字也可拆分。网申页提供多行时逐条填写，只有一个专用文本框时合并选中的条目。
- **填写后复核**　按字段标签、所属区块和已有内容匹配档案，保留页面已有值。侧栏区分待处理、已填写和已有值，点击结果可定位到页面字段。

<details>
<summary>查看本地求职档案示例</summary>

![使用合成资料生成的个人信息与经历概览](docs/images/profile.png)

</details>

## 0.1.5 更新

- **补录遗漏项目**　再次导入完整简历，在审核页勾选「只补录新项目」。确认项目名称和所属实习后保存。已有实习仅用于关联，已保存的职责、项目描述和个人信息保持不变。
- **识别跨页项目**　读取 PDF 时排除重复的简历页脚。实习里的独立标题可结合下一行的项目背景识别。项目只标了一个月份，或把比赛信息和仓库链接放在下一行，也能分别提取。
- **核对项目归属**　使用 AI 解析时，扩展结合原文核对项目边界和归属，补回有明确依据的遗漏条目。遇到无法确认的保存位置，请在完整审核中选择新增、更新或跳过。

## 从源码安装

当前版本为 **0.1.5**，已在 Windows 上使用 Node.js 24 和 pnpm 11 验证。Windows 构建还会调用 .NET Framework C# 编译器，生成可选 AI 功能所需的本机助手。

在包含 `package.json` 的项目根目录执行以下命令。

```powershell
pnpm install --frozen-lockfile
pnpm build
```

1. 在 Chrome 打开 `chrome://extensions`，或在 Edge 打开 `edge://extensions`。
2. 开启「开发者模式」，点击「加载已解压的扩展程序」，选择生成的 **`dist/`**。仓库中的 `extension/` 只含静态资源，直接加载它会提示缺少后台脚本。
3. 点击工具栏上的「网申简历助手」，在侧栏点「打开求职档案」。

更新时在原目录重新构建，保存未完成的编辑后，到扩展管理页点「重新加载」。请保留原安装路径和浏览器配置，避免新扩展实例无法访问原档案。

## 用试用简历体验

建议使用独立的浏览器配置试用示例，避免将合成资料混入日常求职档案。

1. 在「导入简历」中选择 [试用简历.txt](examples/试用简历.txt)，点击「本地解析」。核对两段教育、一段实习、一个项目、两篇论文和五项技能，点「保存已选变更」。
2. 在项目根目录运行 `node scripts/demo.mjs`，用已安装扩展的浏览器打开终端打印的本地地址。
3. 点击扩展图标，展开「选择论文与技能」，保留本次要使用的条目，点「填写本页」。[示例表单](examples/试用网申表.html) 为两篇论文分别提供输入栏，技能共用一个文本框。检查侧栏中的到岗时间与隐私协议。体验完毕后可在终端按 Ctrl+C 停止示例服务。
4. 要体验增量更新，可在「课程提醒工具」旁点「导入补充」，粘贴 `v2 新增移动端提醒。`，检查版本与项目描述的变化，再保存到原记录。

## 可选的 AI 解析

Windows 上可以通过浏览器的 Native Messaging 按需启动本机助手。使用本地解析和网页填表无需配置密钥。启用 AI 时，在 Windows 用户环境变量中设置所选服务的密钥，并在构建后从项目根目录运行以下 PowerShell 命令。Edge 用户将命令中的 `chrome` 改为 `edge`。

```powershell
Start-Process .\native\bin\ResumeAI.exe -ArgumentList '--install','chrome','dist' -WorkingDirectory (Get-Location).Path -Wait
```

| 服务 | Windows 环境变量 | 模型 |
| --- | --- | --- |
| DeepSeek | `DEEPSEEK_API_KEY` | 默认 `deepseek-flash`，也可选择 `deepseek-v4-pro` |
| OpenAI | `OPENAI_API_KEY` | 支持 Chat Completions 和系统指令的模型 ID |
| 通义千问（北京） | `DASHSCOPE_API_KEY` | 对应地域的模型 ID |
| 其他 OpenAI 兼容服务 | `RESUME_AI_API_KEY` 和 `RESUME_AI_BASE_URL` | 服务商提供的模型 ID |

自定义服务使用 HTTPS 基础地址，例如 `https://example.com/v1`。助手会追加 `/chat/completions`，使用 Bearer 认证，读取消息正文中的 JSON 对象。

在「AI 设置」中选择服务和模型，点击「重新检测」查看密钥配置。导入时核对发送地址和文字，可删除不希望发送的内容。点击「发送并解析」后，所选服务会接收预览文字并按其规则计费。助手在请求结束后退出，无需常驻服务或复制连接码。

本机助手仅为当前 Windows 用户注册，绑定到指定浏览器中该路径对应的扩展 ID。移动安装目录后需重新绑定。要移除 Chrome 的本机连接，在项目根目录执行以下命令。

```powershell
Start-Process .\native\bin\ResumeAI.exe -ArgumentList '--uninstall','chrome' -Wait
```

## 隐私与使用边界

- 档案保存在浏览器扩展的本地存储中。密钥由本机助手读取，请勿把真实简历、档案导出、密钥或浏览器配置提交到仓库。
- 网页填表只使用本地规则。点击「填写本页」后，招聘网站可能立即读取或自动保存已填内容，请先确认页面可信。扩展不会代为提交申请。
- 扫描版 PDF 需要先识别文字。跨域嵌入表单、复杂联动控件及无法准确判断的字段可能需要手动处理。请本人核对必填项，处理证件、验证码、附件和协议。

## 开发与验证

完成依赖安装后，在项目根目录运行以下命令。浏览器测试使用独立的临时配置、合成数据和模拟的 AI 响应，无需真实 API Key。

```powershell
pnpm check
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

| 路径 | 内容 |
| --- | --- |
| [src/](src/) | React 档案页和侧栏、导入审核、档案合并、网页字段识别和写入 |
| [extension/](extension/) | Manifest V3 清单、页面模板和样式 |
| [native/](native/) | Windows 本机助手和浏览器注册代码 |
| [scripts/](scripts/) | 构建脚本、示例服务，以及旧版接入服务的回归测试支持 |
| [examples/](examples/) | 合成简历和本地试用表单 |
| [tests/](tests/) | 核心规则、Windows 本机助手与 Chromium 端到端测试 |
