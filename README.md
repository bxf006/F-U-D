# 功能逻辑控制工具

双击根目录的 [index.html](index.html) 即可离线使用，建议用 Chrome 或 Edge 打开。使用压缩包时请先完整解压，保持 `assets`、`tools`、`tools.js` 和 `index.html` 的相对位置不变。要部署到静态网站，可将这些文件和目录一起上传至同一目录。

## 打开和切换工具

- 点击主页卡片进入工具。可以按名称或功能搜索，例如输入「温差」「EEV」或「静音」。
- 点击功能页右侧的「菜单」，可返回主页或打开其他工具。蓝色勾号标识当前页面。点击当前项只收起菜单，保留当前输入。
- 点击「收起」、点击菜单外或按 Esc 都可关闭菜单。菜单按钮挡住内容时，按住它沿屏幕右侧上下拖动即可。
- 点击左上角「收起侧栏」可扩大图表区域，再次点击即可展开。两个工具分别记住各自的侧栏状态。
- 桌面双栏布局下，分别滚动左右两栏可保留另一栏的位置。窄屏下整页滚动。两个工具都可以将鼠标移到曲面上，按住 Ctrl 滚动滚轮进行缩放。
- 悬浮菜单中的「本页导航」可以跳转到图表、参数和历史记录。选择参数或历史记录时，会自动展开侧栏和对应的折叠面板。

## 机型参数和保存记录

| 工具 | 机型配置 | 说明 |
| --- | --- | --- |
| 电子膨胀阀初始开度 | [p-configs.js](tools/eev/p-configs.js) | [初始开度、最小开度、叠加截线与精简表格](tools/eev/配置使用说明.md) |
| 压缩机频率上下限 | [config.js](tools/compressor/config.js) | [双水温查询、初始频率、区间格式与极致精简视图](tools/compressor/README.md) |

两项工具都提供 8、12、16 kW 三组机型参数，首次使用时默认选中 8 kW。修改配置文件后刷新对应页面。膨胀阀工具优先恢复上次保存的参数，需要使用文件中的新参数时，请从「选择 P 参数配置」中选择机型。

两项工具分别使用浏览器 IndexedDB，保留原来的库名和数据结构。修改 P 参数后，切换工具前请点击「保存」或「保存到历史」。历史记录不会写入配置文件或随压缩包转移。更换浏览器、访问来源或清除站点数据后，旧记录可能不可用。

## 新增工具

1. 在 `tools` 下新建目录，例如 `tools/demo/`，放入新功能的 `index.html` 和资源文件。
2. 在新页面的 `<head>` 内、页面自身的样式之后引入以下文件。路径适用于 `tools/demo/index.html` 这一层级。

   ```html
   <link rel="stylesheet" href="../../assets/navigation.css">
   <script defer src="../../tools.js"></script>
   <script defer src="../../assets/navigation.js"></script>
   ```

3. 编辑根目录的 [tools.js](tools.js)，在 `window.toolCatalog` 数组中追加一项。各项之间用英文逗号分隔。

   ```js
   {
     name: '工具名称',
     path: 'tools/demo/index.html',
     description: '说明这个工具能查询或计算什么。',
     tags: ['工况查询', '参数配置'],
     keywords: '其他搜索关键词'
   }
   ```

4. 保存并刷新。主页和每个功能页的菜单都会按照清单顺序显示。只需维护这一份清单。

要在菜单中增加本页快捷链接，给对应区域加上唯一的 `id` 和 `data-hub-section`，例如 `<section id="parameters" data-hub-section="机型参数">`。

`path` 和可选的 `image` 路径都从汇总根目录算起。每个工具应使用独立页面路径。省略 `image` 时会显示默认图标。可选的 `color` 支持 `blue` 和 `teal`，`icon` 支持 `grid`、`valve` 和 `frequency`。
