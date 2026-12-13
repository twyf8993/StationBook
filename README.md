# 站簿 · StationBook

用一台 Android 手机管理多个 AI 中转站，比较同一模型在不同站点和协议下的可用性与响应时间。

**[下载 Android 安装包](https://github.com/twyf8993/StationBook/releases/latest/download/StationBook.apk)** · [版本记录](https://github.com/twyf8993/StationBook/releases) · [配置示例](example.json)

独立 Android 中转站管理工具，包名 `app.stationbook.local`。支持 Android 8 及以上，界面由系统 WebView 加载 APK 内置资源。首次启动站点列表为空。应用直接请求用户配置的站点，无需在手机上另开 HTTP 服务。

## 使用

1. 打开「站点 → 添加」，填写站名、Base URL 和密钥。站点 ID 留空时自动生成，以后改名仍沿用该 ID。可输入多个密钥，圆点选中当前使用的密钥。
2. 「模型管理 → 拉取模型」会合并新发现的 ID，原有选择和别名保留。新发现的模型默认未勾选。也可手动按行添加，手动添加会自动勾选。拉取以站点默认协议为准。
3. 勾选模型后点「四协议检测」。每个模型会向同一站点的四个接口各发一条非流式短请求。默认 30 秒超时，最多并发 3 次。开始前会显示请求总数。点单元格可重测一个协议，点「采用最快成功协议」会为本站所有已选模型保存各自最快的成功协议。
4. 点模型名设置别名。不同站点设置同一个别名后，模型库按别名合并展示。模型库右侧的复制图标会打开接入配置。发送请求始终使用上游模型 ID。
5. 站点页顶部双箭头可复制或导入站簿 v1 JSON。导入按站点 ID 跳过重复项，导出仅含已勾选模型，密钥和历史记录不随配置迁移。更换设备或卸载前另行保管密钥。

## 检测含义

只有 HTTP 成功且协议规定的文字字段包含非空文本才记为可用。模型列表、空白回复、200 错误对象、单独的推理内容都不算成功。64 token 的测试上限可能导致推理模型没有最终文字。Chat 模型可在模型设置中选择 `max_completion_tokens`。耗时从准备请求到解析非流式回复完成。历史最多保留 500 条。切换密钥或改变实际协议地址会清除当前矩阵，旧记录留在历史页。

站点状态为可用表示至少一个已选模型在至少一种协议上曾成功。模型库展示最快成功协议。接入配置则使用模型指定协议或站点默认协议，当前协议是否测通会单独标记。结果没有自动过期机制，应结合检测时间判断。关闭应用后不会定时巡检。

## 对接约定

以 `(stationId, model)` 标识一条上游线路。`alias` 是跨站归类名，可变更。配置中的 `baseURL` 包含 API 版本部分，`endpoint` 是发出 POST 请求的完整地址。需要根域名的 SDK 按其自身的拼接规则填写。已有客户端可从模型接入页复制这些字段，单独提供对应密钥。

| 协议 ID | 默认 POST 路径 | 鉴权头 | 成功文字字段 |
|---|---|---|---|
| `chat` | `/v1/chat/completions` | `Authorization` 使用 Bearer | `choices[0].message.content` |
| `responses` | `/v1/responses` | `Authorization` 使用 Bearer | `output[].content[].text` 或 `output_text` |
| `anthropic` | `/v1/messages` | `x-api-key` 和 `anthropic-version` | `content[].text` |
| `gemini` | `/v1beta/models/{model}:generateContent` | `x-goog-api-key` | `candidates[0].content.parts[].text` |

地址可填 `https://example.org`、`https://example.org/v1` 或带前缀的 `https://example.org/proxy/v1`。自定义协议路径会从域名根开始替换整个路径，例 `/proxy/anthropic/v1`。本机服务支持 `http://127.0.0.1:端口`。其他地址使用 HTTPS。站点 URL 的查询参数、内嵌账号和重定向不会被用于请求。

完整站点导入示例见 `example.json`。导入时不会信任历史检测标记，模型需在本机重新检测。`inherit` 为真表示模型跟随站点协议。`verifiedAt` 是选定协议上次成功的 Unix 毫秒时间，未经验证或最后一次失败时为 null。改名、分组、路由选择与上游 ID 独立。当前版本负责管理和检测，尚未提供本地代理端口、协议转换、故障转移、预算结算或对外调用服务。

## 扩展结构

- `assets/engine.js` 管理协议注册表、路径、请求体、响应解析、模型发现和配置投影。兼容已有协议的新模型直接录入。新增协议时增加注册项，定义版本、路径、鉴权类型、请求体和文字提取器。若模型列表格式不同，同时更新 `discover`。
- `src/Transport.java` 负责原生网络、鉴权、超时和取消。新的鉴权格式应在此增加明确分支，并在 `tests/TransportTest.java` 添加回环用例。响应体限制为 4 MiB。
- `assets/app.js` 负责界面、检测队列和历史。`assets/ui.css` 的 `.grid` 使用四个协议列，增加列时要相应调整窄屏排版。
- `src/Vault.java` 用 Android Keystore 中的 AES 密钥和 GCM 加密应用私有数据。`src/MainActivity.java` 限制 WebView 仅加载内置资源。导出的配置通过字段白名单生成，站点 API 密钥字段只进入本地存储和原生传输层。
- 后续客户端可读取站簿 v1 DTO，将相同别名的多条线路保留为候选集合。新增能力字段时先确定缺失值的含义，例如工具调用、流式、图片与上下文窗口均应默认为未知。基础文字检测结果无法证明这些能力。

## 本机构建与测试

本项目直接使用 JDK 21、aapt2、zip 和 Android SDK 36 的 D8、apksigner。`build.sh` 默认读取 AntiGem Ubuntu 容器中的 SDK，也支持设置 `ANDROID_HOME`。首次打包创建本地调试签名文件 `~/.android/stationbook-debug.jks`。后续覆盖安装需使用同一签名。

```sh
bash build.sh
pnpm add -D jsdom@26
node --test tests/ui.cjs
javac -d "$TMPDIR/StationBookTests" tests/TransportTest.java src/Transport.java
java -cp "$TMPDIR/StationBookTests" app.stationbook.local.TransportTest
```

`StationBook.apk` 是签名后的安装包。UI 测试用内存桥接和模拟协议返回覆盖交互。Transport 测试在 JVM 启动临时本地 HTTP 服务验证请求和响应。Android Keystore 和系统 WebView 的实际运行需要安装 APK 后验证。
