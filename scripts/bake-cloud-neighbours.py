"""Export the actual three production neighbours; Cycles AO with independent UV1 and Decimate LOD."""
import bpy, json, time, math, struct
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'src/assets/models/neighbours'
REPORT = []
START = time.perf_counter()

def inspect(path):
    data = path.read_bytes(); n = struct.unpack_from('<I', data, 12)[0]; doc = json.loads(data[20:20+n])
    return {'bytes': len(data), 'triangles': sum(doc['accessors'][p['indices']]['count']//3 for m in doc['meshes'] for p in m['primitives']),
        'draws': sum(len(m['primitives']) for m in doc['meshes']), 'materials': len(doc['materials']),
        'AOPrimitives': sum('occlusionTexture' in m for m in doc['materials']),
        'UV1Primitives': sum('TEXCOORD_1' in p['attributes'] for m in doc['meshes'] for p in m['primitives'])}

for ident in range(1, 4):
    begin = time.perf_counter(); bpy.ops.wm.read_factory_settings(use_empty=True)
    source = json.loads((OUT/f'neighbour-{ident}-source.json').read_text())
    scene = bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.device='CPU'; scene.cycles.samples=16
    scene.render.threads_mode='FIXED'; scene.render.threads=16
    scene.render.bake.margin=4; scene.render.bake.use_clear=False; scene.render.bake.use_selected_to_active=False
    ao = bpy.data.images.new(f'neighbour-{ident}-AO', width=512, height=512, alpha=False)
    ao.generated_color=(1,1,1,1); ao.colorspace_settings.name='Non-Color'
    settings=bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree')
    settings.interface.new_socket(name='Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
    settings.nodes.new('NodeGroupInput'); settings.nodes.new('NodeGroupOutput')
    objects=[]
    for group in source['groups']:
        positions=group['positions']; normals=group['normals']; count=len(positions)//3
        vertices=[(positions[i*3],-positions[i*3+2],positions[i*3+1]) for i in range(count)]
        faces=[(i,i+1,i+2) for i in range(0,count,3)]
        mesh=bpy.data.meshes.new(group['name']); mesh.from_pydata(vertices,[],faces); mesh.update()
        # Preserve original normal seams and original UV0, adding separate UV1 for baking.
        for polygon in mesh.polygons: polygon.use_smooth=True
        mesh.normals_split_custom_set([(normals[i*3],-normals[i*3+2],normals[i*3+1]) for i in range(count)])
        uv0=mesh.uv_layers.new(name='UVMap'); uv1=mesh.uv_layers.new(name='AOMap')
        for poly in mesh.polygons:
            for loop in poly.loop_indices:
                vi=mesh.loops[loop].vertex_index; uv0.data[loop].uv=(group['uv'][vi*2],1-group['uv'][vi*2+1])
        colors=mesh.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        for i,color in enumerate(colors.data): color.color=(*group['colors'][i*3:i*3+3],1)
        obj=bpy.data.objects.new(group['name'],mesh); scene.collection.objects.link(obj); objects.append(obj)
        obj['materialSlot']=group['material']; obj['sourceNames']='|'.join(group['names'])
        mat=bpy.data.materials.new(group['name']); mat.use_nodes=True
        p=mat.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*group['color'],1)
        p.inputs['Metallic'].default_value=group['metalness']; p.inputs['Roughness'].default_value=group['roughness']
        p.inputs['Emission Color'].default_value=(*group['emissive'],1)
        vertex_color=mat.node_tree.nodes.new('ShaderNodeVertexColor'); vertex_color.layer_name='Color'
        mat.node_tree.links.new(vertex_color.outputs['Color'],p.inputs['Base Color'])
        tex=mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=ao
        uv=mat.node_tree.nodes.new('ShaderNodeUVMap'); uv.uv_map='AOMap'; mat.node_tree.links.new(uv.outputs['UV'],tex.inputs['Vector'])
        gltf=mat.node_tree.nodes.new('ShaderNodeGroup'); gltf.node_tree=settings; gltf.name='glTF Settings'
        mat.node_tree.links.new(tex.outputs['Color'],gltf.inputs['Occlusion']); mat.node_tree.nodes.active=tex
        mesh.materials.append(mat)
    for obj in objects: obj.select_set(True); obj.data.uv_layers.active_index=1
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.012,area_weight=.1)
    bpy.ops.object.mode_set(mode='OBJECT')
    bake_start=time.perf_counter(); bpy.ops.object.bake(type='AO'); bake_seconds=time.perf_counter()-bake_start
    ao.filepath_raw=str(OUT/f'neighbour-{ident}-ao.png'); ao.file_format='PNG'; ao.save(); ao.pack()
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/f'neighbour-{ident}-editable.blend'))
    high=OUT/f'neighbour-{ident}-high.glb'
    # UV0 remains the runtime original texture coordinate; glTF occlusion points at UV1.
    for obj in objects: obj.data.uv_layers.active_index=0
    export_args=dict(export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_cameras=False,export_lights=False,export_animations=False)
    bpy.ops.export_scene.gltf(filepath=str(high),**export_args)
    models=[dict(level='high',file=high.name,**inspect(high))]
    for label,ratio in [('medium',.52),('low',.22)]:
        bpy.ops.wm.open_mainfile(filepath=str(OUT/f'neighbour-{ident}-editable.blend'))
        meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
        for obj in meshes:
            obj.select_set(True); bpy.context.view_layer.objects.active=obj
            modifier=obj.modifiers.new('Production_LOD','DECIMATE'); modifier.decimate_type='COLLAPSE'; modifier.ratio=ratio
            modifier.use_collapse_triangulate=True; bpy.ops.object.modifier_apply(modifier=modifier.name)
            obj.data.uv_layers.active_index=0
        destination=OUT/f'neighbour-{ident}-{label}.glb'; bpy.ops.export_scene.gltf(filepath=str(destination),**export_args)
        models.append(dict(level=label,file=destination.name,ratio=ratio,**inspect(destination)))
    REPORT.append({'id':ident,'sourceDraws':source['originalDraws'],'sourceTriangles':source['originalTriangles'],
        'AOSize':[512,512],'AOSeconds':bake_seconds,'seconds':time.perf_counter()-begin,'models':models})
    print('PRODUCTION_NEIGHBOUR='+json.dumps(REPORT[-1]),flush=True)

report={'generator':'Blender '+bpy.app.version_string,'source':'actual production neighbour geometry, original UV0, instance colors and material slots',
    'notes':['AO only, preserving realtime day/night and original runtime material shaders','Current terrain footings and steps remain procedural','GLB geometry is merged by original material; no private photos included'],
    'seconds':time.perf_counter()-START,'neighbours':REPORT}
(OUT/'cloud-models-manifest.json').write_text(json.dumps(report,indent=2,ensure_ascii=False))
print('CLOUD_PRODUCTION_DONE='+json.dumps(report),flush=True)
