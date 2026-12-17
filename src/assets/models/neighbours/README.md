# 三户正式邻居的云建模产物

模型来自本项目现有三户木屋的真实几何，保留各户配色、屋顶、门棚、老虎窗、窗棂、花箱、柴架与五金。不是把试验中的通用木屋替换进正式场景。

`neighbour-N-editable.blend` 是云端 Blender 4.2.5 LTS 的可编辑工程。每户有一张 512×512 的 Cycles 静态 AO 图。GLB 的 UV0 保留原木纹、积雪及窗帘纹理坐标；UV1 独立用于 AO。中、低档来自同一高档几何的 Decimate，继续复用原 AO。

| 木屋 | 原静态绘制 | 合并后静态绘制 | 高档三角 | 中档三角 | 低档三角 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 第一户 | 33 | 10 | 8,516 | 4,423 | 1,869 |
| 第二户 | 35 | 12 | 8,444 | 4,386 | 1,850 |
| 第三户 | 37 | 12 | 8,772 | 4,556 | 1,924 |

以上只核算云模型覆盖的静态构件。每户随地形生成的石基、踏步，以及邻域独立的烟雾和灯串继续使用原实现。合并按照原材质分组，所以中低档降低三角数，高中低的材质绘制次数相同。

运行时模块 `CloudNeighbourModels.ts` 使用 GLTFLoader 和 MeshoptDecoder，按屏幕占比切换并保留迟滞。高清查看强制高档，加载缺失时保留原件。原木纹、积雪和窗帘视差材质重新绑定，AO 不含固定日夜光照。

在项目根目录重建：

```sh
node scripts/export-cloud-neighbours.cjs
/path/to/blender -b --python scripts/bake-cloud-neighbours.py
node scripts/compress-cloud-neighbours.mjs
node scripts/test-cloud-neighbour-models.mjs
```

生成与压缩工具依赖在 `devDependencies`，无需用户电脑安装 Blender。云端构建时只需指定可用的 Blender 路径。网页运行仅加载 GLB，工程、源数组和 PNG 原件不参与线上资源请求。

`cloud-models-manifest.json` 记录真实烘焙时间、三档数目、压缩字节及解码复验。`docs/iterations/2026-12-17/cloud-integration/neighbour-loader-validation.json` 记录 Three.js 加载、源模型高档逐顶点对照、切档和销毁测试。Node 图像包装只检查 PNG 尺寸，GPU 画面需在浏览器单独验证。
