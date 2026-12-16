# 礼物模型与组件来源

## 坐姿小熊

“Teddy bears” — hectopod，CC BY 4.0。

- 作者：https://sketchfab.com/hectopod
- 原模型：https://sketchfab.com/3d-models/teddy-bears-e84b12b4ac20402aaf4d40f2219cd0e2
- 许可：https://creativecommons.org/licenses/by/4.0/
- 本地文件：`teddy-bear.glb`
- 获取的静态衍生版：https://github.com/HaktanSaglam/blender-game-style-skills/blob/main/examples/bear/bear.glb
- 上游修改：保留坐姿熊、烘焙骨骼姿势、移除针织贴图、镜像、归一化。
- 本项目修改：运行时改为奶油色毛绒、酒红缎带，加入细织物凹凸；缩放与旋转后放入礼盒。

## 礼盒缎带曲面

`RibbonGeometry.ts` 改编自 yomotsu/ribbon-geometry，© 2021 @yomotsu，MIT。

- 来源：https://github.com/yomotsu/ribbon-geometry
- 完整许可：`ribbon-MIT.txt`
- 本项目修改：Three.js 0.170 的类型适配；用双面宽缎带替换圆管蝴蝶结，加入自然扭转与垂落尾端。

## 立体信封组件

纸芯、独立正反面与封口铰链的组件结构改编自 Ansaafanas/birthday-surprise，MIT。

- 来源：https://github.com/Ansaafanas/birthday-surprise/blob/main/script.js
- 完整许可：`envelope-MIT.txt`
- 本项目修改：改为本场景尺寸与标准光照材质；移除原生日图像与 UI；加入象牙纸纹、金边、真实分层封口、蜡印、丝带及半露信纸。

## 心形吊坠

心形轮廓使用 Three.js 官方 `HeartCurve`，© Three.js authors，MIT。

- 来源：https://github.com/mrdoob/three.js/blob/r170/examples/jsm/curves/CurveExtras.js
- 许可：https://github.com/mrdoob/three.js/blob/r170/LICENSE
- 本项目修改：生成平滑倒角的金色吊坠，添加独立链环、扣环与丝绒内托。

以上资源全部随应用本地打包，运行时不连接第三方模型网站。
