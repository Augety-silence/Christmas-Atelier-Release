# 木屋家具与陈列模型来源

## AntiqueCamera

- 作者：Maximillan Kamps，UX3D，2018。
- 原始模型：[KhronosGroup/glTF-Sample-Assets / AntiqueCamera](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/AntiqueCamera)。
- 原始二进制：[AntiqueCamera.glb](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/AntiqueCamera/glTF-Binary/AntiqueCamera.glb)。
- 模型、纹理、二进制采用 [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode)。原项目的许可元文档采用 CC-BY-4.0；原始许可证逐字保存在 `AntiqueCamera-LICENSE.md`。
- 三脚架腿上的 UX3D 标记保留在原模型语境中，不作为本项目品牌使用；其独立说明见 [LicenseRef-LegalMark-UX3D.txt](https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/LICENSES/LicenseRef-LegalMark-UX3D.txt)。模型许可不扩展为其他语境的商标使用权。
- 本地改动：保持原有 20,066 个三角形，将六张 2048×2048 内嵌纹理缩小至 512×512，并以 JPEG 重编码；静态缩放为玻璃柜内的摄影藏品。
- 原下载 17,540,348 字节；优化后 1,068,824 字节。SHA-256：`e2f5524adaf80d7e826d359d6afe91dedf889d7bd8f0d53dc14c4f19a2a64282`。
- `antique-camera.json` 是同一 GLB 的 Base64 包装，用于当前 EdenX/TypeScript 配置下的本地资源加载。运行时不访问 GitHub。

桌组、厨房、餐桌和展示柜框架是本项目组合设计，使用项目已有的书籍、灯、茶杯、茶壶、水晶球组件；不声称这些家具是上述作者的作品。

## Mac 笔记本上的苹果标志

- 苹果轮廓采用 Font Awesome Free 6.7.2 `brands/apple.svg`。Copyright 2024 Fonticons, Inc.
- 来源：https://github.com/FortAwesome/Font-Awesome/blob/6.7.2/svgs/brands/apple.svg
- 图标许可：CC BY 4.0，https://creativecommons.org/licenses/by/4.0/ 。
- 本地修改：将 SVG 贝塞尔路径转换为轻微挤出的三维轮廓，调整坐标和法线，赋予柔白发光材质。笔记本机身、键盘、屏幕、接口等由本项目建模；Apple 商标属于其所有者。

## 试卷桌面彩蛋

用户提供的原始六级页面保存于 `src/assets/desk/`：第2套页面 `cet6-june-2026.png`、四页带手写批注的试卷 `cet6-annotated-01.jpg` 至 `cet6-annotated-04.jpg`，以及作文笔记 `cet6-writing-notes.jpg`。点击桌上 A4 纸，六张原图以不同角度同时散落展开；可拖动纸张，点选后放大阅读并返回散纸。三维纸面使用第2套页面，统一为米黄色纸面；不补写用户未提供的试题。

电脑界面使用用户提供的已永久模糊并清除元数据的横版截图 `study-desktop-blurred.png`。Mac 放在环形桌左侧转角，与主显示器显示同一截图；点击电脑打开横版脱敏图片，与六级草稿纸内容分离。

## 现代家居素材

五款现成家具及其纹理采用 CC0-1.0，几何与贴图均本地打包。

- 木壳休闲椅：Kuutti Siitonen / Poly Haven，https://polyhaven.com/a/mid_century_lounge_chair 。
- 灰布沙发：Mint，https://mint.gg/free-3d-models/modern-gray-sofa 。
- 布艺躺椅：Mint，https://mint.gg/free-3d-models/fabric-recliner-chair 。
- 圆形石面茶几：Ulan Cabanilla / Poly Haven，https://polyhaven.com/a/coffee_table_round_01 。
- 现代木柜：Patrik Pangerl / Poly Haven，https://polyhaven.com/a/modern_wooden_cabinet 。原动画未引入，使用默认静止门扇。
- 橡木地板材质：Dimitrios Savva / Poly Haven，https://polyhaven.com/a/oak_wood_planks 。原始 1K 色彩、OpenGL 法线和粗糙度图重新编码为 WEBP，按 1.2 米重复。
- 许可：https://creativecommons.org/publicdomain/zero/1.0/ 。

第29轮阅读区新增：Leather Ottoman，Caspian Fortune / Poly Haven，https://polyhaven.com/a/Ottoman_01 ，CC0-1.0；Modern Floor Lamp，Mint，https://mint.gg/free-3d-models/modern-floor-lamp ，CC0-1.0。保留原网格与UV，等比缩放，贴图上限1024px。灯罩高度范围添加局部发光，不改变灯杆颜色。

第31轮当前家居：Fabric Loveseat / Mint，https://mint.gg/free-3d-models/fabric-loveseat ，CC0-1.0，替换灰布沙发；低坐高比例调整并校正法线，布面暖色化，拓扑、UV 与木脚保留。Round Papasan Chair / Mint，https://mint.gg/free-3d-models/round-papasan-chair ，CC0-1.0，替换木壳金属脚休闲椅，保留原厚垫及浅藤造型。Fabric Recliner 原红棕布面局部暖驼色化。Mac 暖色桌面为本项目自绘，未使用系统壁纸；上层用户提供的脱敏截图保留。

第32轮：脚凳原皮革色图暖驼色化，保留缝线、法线与木底；增加现有羊毛软垫组件，按原模型顶面承托。橡木地板粗糙度图调整至 .64–1，材质粗糙度 .96，保留原色图和法线图。杯子缎面陶瓷与普通釉面分开缓存，两层热饮不使用镜面釉，细金边保持低反光。地面坐垫、床尾毯与电脑桌面统一暖色及中文。

2026-12-16：从用户提供的离线附件恢复 modern-lounge 靠垫雕塑顶点、法线与材质；索引、UV、19552 个三角形及整体包围盒保持一致。文件大小与 SHA-256 已同步到 manifest。
