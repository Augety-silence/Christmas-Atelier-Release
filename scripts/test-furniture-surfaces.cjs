const assert=require('node:assert/strict');
const {createSceneLoader}=require('./scene-test-loader.cjs');
(async()=>{
  const {load,THREE}=await createSceneLoader();
  const surfaces=load('src/lib/scene/materials.ts');
  for(const style of ['linen','wool','velvet']){
    const first=surfaces.textileSurface('#c4b291',style,true);
    const same=surfaces.textileSurface('#c4b291',style,true);
    assert.equal(first,same,'同参数织物复用材质');
    const other=surfaces.textileSurface('#957650',style,true);
    assert.equal(first.map,other.map,'不同色织物复用原织纹');
    assert.equal(first.bumpMap,first.roughnessMap,'微高度与粗糙度复用线性图');
    assert.equal(first.map.colorSpace,THREE.SRGBColorSpace);
    assert.equal(first.bumpMap.colorSpace,THREE.NoColorSpace);
    assert(first.bumpScale<=.001 && first.roughness>=.9,'织物保留小尺度凹凸与柔和响应');
  }
  assert.equal(surfaces.ceramicSurface('#ffffff',true),surfaces.ceramicSurface('#ffffff',true));
  assert.equal(surfaces.woodSurface('#87684b',948),surfaces.woodSurface('#87684b',948));
  const room=load('src/lib/scene/interior.ts').createInterior({loadAssets:false});await room.readyPromise;
  const basement=load('src/lib/scene/Basement.ts').createBasement();
  const glass=[];room.root.traverse(o=>{if(o.name.startsWith('cabinet-glass-'))glass.push(o);});
  assert.equal(glass.length,8);for(const pane of glass){
    assert.equal(pane.material,glass[0].material,'八个玻璃面共享一个材质');
    assert.equal(pane.material.depthWrite,false);assert.equal(pane.material.forceSinglePass,true);
    assert.equal(pane.material.transmission ?? 0,0,'玻璃不启用透射采样');
  }
  const textureVersions=new Map(),geometries=new Map();
  for(const root of [room.root,basement.root])root.traverse(o=>{
    if(o.isMesh){geometries.set(o,o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material]))
      for(const v of Object.values(m))if(v?.isTexture&&v.name.startsWith('home-'))textureVersions.set(v,v.version);}
  });
  for(const time of [8,8.2,8.4,8.6]){room.update(time);basement.update(time);}
  for(const [mesh,geometry] of geometries)assert.equal(mesh.geometry,geometry,'室内更新不创建家具网格');
  for(const [texture,version]of textureVersions)assert.equal(texture.version,version,'静态材质不逐帧重绘上传');
  assert(textureVersions.size>5 && textureVersions.size<=24,'共享家具材质纹理预算');
  console.log(JSON.stringify({ok:true,staticTextures:textureVersions.size,stableGeometries:geometries.size,sharedGlass:glass.length},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
