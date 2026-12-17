# Christmas Atelier

一间安放回忆的圣诞木屋。雪夜、壁炉、沙发、相册，还有楼下值得纪念的时光。

**[进入公开网页](https://augety.top/christmas/)** · [观看40秒介绍视频](docs/release/Christmas-Atelier-release-40s-1080p60.mp4)

![雪夜木屋全景](docs/release/screenshots/01-snow-home.jpg)

## 云端建模与高清场景

三户近邻沿用小屋原有造型，在云端生成 AO 贴图与三档模型，网页首次只加载镜头需要的档位：木板、窗框、雪沿、门棚和烟囱都保留各自的细节。远处 42 户房子按实际视野筛选，窗光与房屋一起出入视野。

![新版雪夜与邻里全景](docs/release/cloud-exterior.jpg)

<table>
<tr>
<td width="50%"><img src="docs/release/cloud-neighbour-wide.jpg" alt="邻居木屋、暖窗与雪顶" width="420"><br>邻居木屋、暖窗与雪顶</td>
<td width="50%"><img src="docs/release/cloud-neighbour-detail.jpg" alt="木板、门棚、窗沿与墙角" width="420"><br>木板、门棚、窗沿与墙角</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/cloud-living-room.jpg" alt="壁炉、沙发与居家陈列" width="420"><br>壁炉、沙发与居家陈列</td>
<td width="50%"><img src="docs/release/cloud-basement.jpg" alt="楼下值得纪念的时光" width="420"><br>楼下值得纪念的时光</td>
</tr>
</table>

这一轮同时调整了网页的加载与渲染方式：家具顶点使用无损压缩资源，照片最多六张有序预取，静态几何合批保留索引。近邻静态绘制提交从 105 次降至 34 次；远村三个视角测试的提交三角数减少约 69%–88%。这些是模型与提交成本的实测结果，实际帧率仍取决于设备和视角。完整几何、加载与资源释放检查见 `docs/iterations/2026-12-17/`，运行 `npm run test:optimization` 可复核本轮优化。

近邻屋檐附近的高视角返程误碰撞已修正，保留真实屋顶的阻挡和原有外观。相册、地下室投影、收藏拿起与场景切换均已复核，136 项回归检查累计全部通过。

## 木屋与客厅

从雪夜和门廊走进客厅，看看壁炉、沙发、甜点与桌上的实体相册。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/02-tree-photos.jpg" alt="圣诞树与模糊挂照" width="420"><br>圣诞树与模糊挂照</td>
<td width="50%"><img src="docs/release/screenshots/03-porch.jpg" alt="门廊暖光" width="420"><br>门廊暖光</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/04-living-room.jpg" alt="客厅全景" width="420"><br>客厅全景</td>
<td width="50%"><img src="docs/release/screenshots/05-fireplace.jpg" alt="壁炉与柴火" width="420"><br>壁炉与柴火</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/06-sofa.jpg" alt="沙发与靠垫" width="420"><br>沙发与靠垫</td>
<td width="50%"><img src="docs/release/screenshots/07-desserts.jpg" alt="甜点拼盘" width="420"><br>甜点拼盘</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/08-table-album.jpg" alt="桌面实体相册" width="420"><br>桌面实体相册</td>
<td width="50%"><img src="docs/release/screenshots/11-kitchen.jpg" alt="厨房备餐区" width="420"><br>厨房备餐区</td>
</tr>
</table>

## 书桌与藤椅

弧形书桌放着书本和电脑；藤椅与坐垫组成一个安静的角落。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/09-curved-desk.jpg" alt="弧形书桌" width="420"><br>弧形书桌</td>
<td width="50%"><img src="docs/release/screenshots/25-arc-desk-book-0-73-0.jpg" alt="摆渡人1" width="420"><br>摆渡人1</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/26-arc-desk-book-0-73-1.jpg" alt="摆渡人2" width="420"><br>摆渡人2</td>
<td width="50%"><img src="docs/release/screenshots/27-arc-desk-book-0-73-2.jpg" alt="摆渡人3" width="420"><br>摆渡人3</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/28-arc-desk-mac-laptop.jpg" alt="书桌 Mac" width="420"><br>书桌 Mac</td>
<td width="50%"><img src="docs/release/screenshots/43-rattan-chair.jpg" alt="放大1.5倍的藤椅" width="420"><br>放大1.5倍的藤椅</td>
</tr>
</table>

## 照片墙与相册

点击桌上的相册，从封面翻开；点击照片墙，直接进入对应图片页。公开版本中的照片保持模糊。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/10-photo-wall.jpg" alt="照片墙" width="420"><br>照片墙</td>
<td width="50%"><img src="docs/release/screenshots/39-album-cover.jpg" alt="相册封面 UI" width="420"><br>相册封面 UI</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/40-album-spread.jpg" alt="相册首组双页" width="420"><br>相册首组双页</td>
<td width="50%"><img src="docs/release/screenshots/41-wall-spread.jpg" alt="照片墙直达27–28双页" width="420"><br>照片墙直达27–28双页</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/42-photo-detail.jpg" alt="照片大图（仍模糊）" width="420"><br>照片大图（仍模糊）</td>
<td></td>
</tr>
</table>

## 随身物与纪念物

帽子、围巾、玩偶、相机和礼物，被安放在这间木屋里。500天项链可以从展柜中拿起查看。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/12-cabinet.jpg" alt="玻璃展柜" width="420"><br>玻璃展柜</td>
<td width="50%"><img src="docs/release/screenshots/17-entry-fleece-hat.jpg" alt="抓绒帽" width="420"><br>抓绒帽</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/18-entry-baseball-hat.jpg" alt="酒红棒球帽" width="420"><br>酒红棒球帽</td>
<td width="50%"><img src="docs/release/screenshots/19-entry-beret-hat.jpg" alt="黑色贝雷帽" width="420"><br>黑色贝雷帽</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/20-entry-pastel-scarf.jpg" alt="雾蓝粉灰围巾" width="420"><br>雾蓝粉灰围巾</td>
<td width="50%"><img src="docs/release/screenshots/21-entry-black-white-scarf.jpg" alt="黑白针织围巾" width="420"><br>黑白针织围巾</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/22-sofa-pig-plush-keepsake.jpg" alt="趴趴猪" width="420"><br>趴趴猪</td>
<td width="50%"><img src="docs/release/screenshots/23-sofa-dog-plush-keepsake.jpg" alt="趴趴狗" width="420"><br>趴趴狗</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/24-snacks-plate.jpg" alt="甜点特写" width="420"><br>甜点特写</td>
<td width="50%"><img src="docs/release/screenshots/29-pig-ice-cream-keepsake.jpg" alt="猪猪冰淇淋与钻戒" width="420"><br>猪猪冰淇淋与钻戒</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/30-pooh-crystal-keepsake.jpg" alt="维尼水晶球" width="420"><br>维尼水晶球</td>
<td width="50%"><img src="docs/release/screenshots/31-dji-gift-drone.jpg" alt="大疆无人机" width="420"><br>大疆无人机</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/32-casio-calculator-keepsake.jpg" alt="卡西欧计算器" width="420"><br>卡西欧计算器</td>
<td width="50%"><img src="docs/release/screenshots/33-brick-polaroid-keepsake.jpg" alt="积木拍立得" width="420"><br>积木拍立得</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/34-sony-a7c-ii-keepsake.jpg" alt="Sony A7C II" width="420"><br>Sony A7C II</td>
<td width="50%"><img src="docs/release/screenshots/35-fuji-xt50-keepsake.jpg" alt="富士 X-T50" width="420"><br>富士 X-T50</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/36-lucrece-necklace.jpg" alt="珍珠土星项链" width="420"><br>珍珠土星项链</td>
<td></td>
</tr>
</table>

## 地下室：值得纪念的时光

楼下有床品、书桌与墙面投影，让珍惜的片段留在家里。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/13-bedroom.jpg" alt="地下室床品" width="420"><br>地下室床品</td>
<td width="50%"><img src="docs/release/screenshots/14-projector.jpg" alt="投影仪机身" width="420"><br>投影仪机身</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/15-projection.jpg" alt="地下室墙面投影" width="420"><br>地下室墙面投影</td>
<td width="50%"><img src="docs/release/screenshots/37-bedside-philosophy-book.jpg" alt="床头哲学书" width="420"><br>床头哲学书</td>
</tr>
<tr>
<td width="50%"><img src="docs/release/screenshots/38-mac-laptop.jpg" alt="地下室 Mac" width="420"><br>地下室 Mac</td>
<td width="50%"><img src="docs/release/screenshots/44-basement-desk.jpg" alt="地下室书桌与调整后的电脑" width="420"><br>地下室书桌与调整后的电脑</td>
</tr>
</table>

## 雪夜收尾

离开木屋，灯光还留在雪地上。

<table>
<tr>
<td width="50%"><img src="docs/release/screenshots/16-ending.jpg" alt="雪夜收尾" width="420"><br>雪夜收尾</td>
<td></td>
</tr>
</table>

## 视频与素材

介绍视频为 **40秒 · 1920×1080 · 60fps**，包含中文字幕、配乐和轻柔柴火声。完整细节图共44张，均直接展示在本 README 中；[分镜与素材清单](docs/release/README.md)可用于后续发布介绍。

## 隐私与开发

这是独立的公开仓库。私人照片与相册封面使用不可逆模糊素材，仓库不包含私人原图、个人仓库历史或访问口令。

使用 Node.js 22：

```sh
npm ci --legacy-peer-deps
npm run dev
npm run build
```

构建前会核验公开素材清单。
