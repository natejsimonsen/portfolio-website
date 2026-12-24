"""The garden scene, built and path-traced in Blender.

  blender -b --factory-startup --python tools/garden.py -- <rocks dir> <out dir> [options]

    --frame wide|tall     landscape or portrait camera
    --theme day|night     which light
    --plate sand|stones|both   'both' is a normal picture, for checking the look
    --scale 0.4 --samples 48   smaller, faster test renders
    --mesh                only write garden.bin and garden.json for the page

The page shows two pictures per view: the sand with the stones hidden (their
shadows stay), and the stones alone. It projects both back onto the real shapes.
"""
import bmesh
import bpy
import argparse
import json
import math
import os
import sys

import numpy as np
from mathutils import Euler, Matrix, Vector

ap = argparse.ArgumentParser()
ap.add_argument('rocks')
ap.add_argument('out')
ap.add_argument('--frame', default='wide')
ap.add_argument('--theme', default='day')
ap.add_argument('--plate', default='both')
ap.add_argument('--scale', type=float, default=1)
ap.add_argument('--samples', type=int, default=256)
ap.add_argument('--mesh', action='store_true')
args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:])

# The camera: where it stands, how far it tilts down, field of view, picture size.
# `left` is how many of those pixels are extra room on the left: the page slides the
# view that way so the stones stand clear of the text.
FRAMES = {
    'wide': dict(at=(0, -9.5, 2.5), tilt=-2.6, pan=0, fov_y=34, size=(3600, 1800), left=720),
    'tall': dict(at=(1.35, -13.5, 2.3), tilt=2.0, pan=-1.5, fov_y=40, size=(1290, 2400), left=0),
}

# name, scan, position, height, width stretch, rotation (degrees), depth sunk, ring count
STONES = [
    ('master', 'boulder_01', (2.7, 1.6), 2.9, 0.86, (90, 8, 243), 0.10, 9),
    ('companion', 'rock_07', (3.85, 0.9), 0.48, 1.0, (0, 0, 25), 0.2, 6),
    ('small', 'namaqualand_boulder_05', (1.5, 0.9), 0.24, 1.0, (0, 0, 130), 0.25, 5),
    ('far', 'namaqualand_boulder_04', (-8.5, 30), 1.7, 1.0, (0, 0, 180), 0.15, 8),
    ('farther', 'namaqualand_boulder_03', (2.4, 37), 1.9, 1.0, (0, 0, 90), 0.15, 8),
]

SPACING = 0.21  # between rake lines
DEPTH = 0.062  # of each groove
SLANT = math.radians(9)  # the straight rows lean a little off the view

LIGHT = {
    'day': dict(sun=(1.0, 0.84, 0.66), power=6.5, high=14, side=-47, size=1.2, sky=(0.86, 0.90, 1.0), fill=0.7, exposure=0.1),
    'night': dict(sun=(0.80, 0.88, 1.0), power=1.9, high=15, side=-47, size=1.0, sky=(0.42, 0.52, 0.80), fill=0.2, exposure=0.0),
}[args.theme]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------- stones ----------
def grey_stone(material):
    """Turn a scan's own colours into dark, nearly neutral stone."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    base = shader.inputs['Base Color']
    if base.links:
        source = base.links[0].from_socket
        hue = nodes.new('ShaderNodeHueSaturation')
        hue.inputs['Saturation'].default_value = 0.16
        hue.inputs['Value'].default_value = 0.52 if args.theme == 'day' else 1.0  # moonlight needs paler stone
        links.new(source, hue.inputs['Color'])
        links.new(hue.outputs['Color'], base)


def add_stone(name, scan, at, height, stretch, turn, sunk, rings):
    with bpy.data.libraries.load(os.path.join(args.rocks, scan, f'{scan}.blend')) as (src, dst):
        dst.objects = [n for n in src.objects if n.endswith('LOD0')]
    stone = dst.objects[0]
    stone.name = name
    stone.parent = None
    scene.collection.objects.link(stone)
    mesh = stone.data
    points = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', points)
    points = points.reshape(-1, 3) @ np.array(Euler([math.radians(a) for a in turn]).to_matrix()).T
    low, high = points.min(0), points.max(0)
    k = height / ((high[2] - low[2]) * (1 - sunk))
    points -= [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]
    points *= [k * stretch, k * stretch, k]
    points += [at[0], at[1], -height * sunk / (1 - sunk)]
    mesh.vertices.foreach_set('co', points.astype(np.float32).ravel())
    mesh.update()
    stone.matrix_world = Matrix()
    for slot in stone.material_slots:
        if slot.material and 'greyed' not in slot.material:
            grey_stone(slot.material)
            slot.material['greyed'] = True
    foot = points[(points[:, 2] > -0.05) & (points[:, 2] < 0.12)][:, :2]
    return dict(object=stone, foot=foot, rings=rings)


stones = [add_stone(*s) for s in STONES]
frame = FRAMES[args.frame]


# ---------- what the page needs: thin shapes and the two cameras ----------
def view_matrix(f):
    turn = Euler((math.radians(90 + f['tilt']), 0, math.radians(f['pan']))).to_matrix().to_4x4()
    return Matrix.Translation(f['at']) @ turn


if args.mesh:
    os.makedirs(args.out, exist_ok=True)
    places, faces, start = [], [], 0
    for s in stones:
        bm = bmesh.new()
        bm.from_mesh(s['object'].data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
        thin = bpy.data.meshes.new('thin')
        bm.to_mesh(thin)
        bm.free()
        o = bpy.data.objects.new('thin', thin)
        scene.collection.objects.link(o)
        m = o.modifiers.new('d', 'DECIMATE')
        m.ratio = min(1, 2600 / len(thin.polygons))
        bpy.context.view_layer.update()
        done = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        done.calc_loop_triangles()
        # Swell each stone slightly: its real outline comes from the picture's own cut-out.
        grow = 0.035 if s['object'].name in ('master', 'companion', 'small') else 0.06
        places += [v.co + v.normal * grow for v in done.vertices]
        faces += [i + start for t in done.loop_triangles for i in t.vertices]
        start += len(done.vertices)
    p = np.array([(v.x, v.z, -v.y) for v in places], np.float32)  # Blender is z-up, the page y-up
    size = float(np.abs(p).max())
    with open(os.path.join(args.out, 'garden.bin'), 'wb') as f:
        f.write(np.round(p / size * 32767).astype('<i2').tobytes())
        f.write(np.array(faces, '<u2').tobytes())
    views = {}
    for key, f in FRAMES.items():
        views[key] = dict(at=[f['at'][0], f['at'][2], -f['at'][1]], tilt=f['tilt'], pan=f['pan'], fovY=f['fov_y'], aspect=round((f['size'][0] - f['left']) / f['size'][1], 5), left=round(f['left'] / f['size'][1], 5))
    json.dump(dict(points=len(p), corners=len(faces), size=size, views=views), open(os.path.join(args.out, 'garden.json'), 'w'), indent=1)
    print('MESH', len(p), len(faces) // 3)
    sys.exit()


# ---------- sand ----------
def noise(x, y, seed, octaves=3):
    """Cheap smooth noise from a few turned sine waves."""
    rng = np.random.default_rng(seed)
    total = np.zeros_like(x)
    for i in range(octaves * 3):
        a = rng.uniform(0, math.tau)
        k = 1.7 ** (i / 3) * rng.uniform(0.8, 1.2)
        total += np.sin((x * math.cos(a) + y * math.sin(a)) * k + rng.uniform(0, math.tau)) / 1.25 ** i
    return total / 3


def outline_distance(x, y, foot):
    """Distance to a stone's rounded footprint, measured from its centre."""
    centre = (foot.min(0) + foot.max(0)) / 2
    arm = foot - centre
    angle, reach = np.arctan2(arm[:, 1], arm[:, 0]), np.hypot(arm[:, 0], arm[:, 1])
    bins = 48
    r = np.zeros(bins)
    np.maximum.at(r, ((angle + math.pi) / math.tau * bins).astype(int) % bins, reach)
    r[r == 0] = r[r > 0].mean()
    soft = np.exp(-0.5 * (np.minimum(np.arange(bins), bins - np.arange(bins)) / 4.5) ** 2)
    r = np.real(np.fft.ifft(np.fft.fft(r) * np.fft.fft(soft / soft.sum())))
    dx, dy = x - centre[0], y - centre[1]
    at = (np.arctan2(dy, dx) + math.pi) / math.tau * bins - 0.5
    lo = np.floor(at).astype(int)
    t = at - lo
    return np.hypot(dx, dy) - (r[lo % bins] * (1 - t) + r[(lo + 1) % bins] * t)


def smooth_min(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def sand_mesh():
    # A fan of points in front of the camera: dense close by, sparse far away.
    rows, cols = int(5200 * max(0.5, args.scale)), int(3700 * max(0.5, args.scale))
    cx, cy, cz = frame['at']
    steepest = math.radians(frame['fov_y'] / 2 - frame['tilt'] + 4)
    near, far = cz / math.tan(steepest), 130
    # evenly spaced on screen up close, never coarser than 6 cm to 30 m out
    t = np.linspace(0, 1, rows)
    screen = 1 / ((1 - t) / near + t / far)
    even = near * (far / near) ** t
    dist = 0.5 * screen + 0.5 * even
    half = math.tan(math.radians(frame['fov_y'] / 2)) * frame['size'][0] / frame['size'][1] * 1.35
    side = np.linspace(-1, 1, cols)
    y = np.repeat((cy + dist)[:, None], cols, 1)
    x = cx + side[None, :] * (dist[:, None] * half + 1.5)

    wide = noise(x * 0.35, y * 0.35, 3) * 0.05
    across = x * math.cos(SLANT) - y * math.sin(SLANT) + noise(x * 0.3, y * 0.22, 5) * 0.09
    d = None
    reach = np.zeros_like(x)
    for s in stones:
        one = outline_distance(x, y, s['foot'])
        zone = one - s['rings'] * SPACING
        d = one if d is None else smooth_min(d, one, 0.55)
        reach = zone if s is stones[0] else smooth_min(reach, zone, 0.55)
    def groove(v):
        # soft crests, tighter troughs, like a wooden rake leaves
        return 1 - np.abs(np.sin(v / SPACING * math.pi)) ** 1.25 * 1.0
    straight = groove(across)
    ring = 1.35 * groove((d - 0.04) * 0.86)  # wider and deeper, so the ripples lead the eye
    inside = 1 / (1 + np.exp(np.clip(reach / 0.018, -40, 40)))
    h = -DEPTH * (straight * (1 - inside) + ring * inside)
    # a small raised lip where the rings meet the rows, and sand banked at each stone
    h += 0.016 * np.exp(-(reach / 0.05) ** 2)
    h += 0.07 * np.exp(-np.clip(d, 0, 9) / 0.10)
    wear = 0.86 + 0.14 * noise(x * 1.3, y * 1.3, 9)
    grain = np.random.default_rng(1).normal(0, 1, x.shape)
    clump = noise(x * 14, y * 14, 11, 4)
    z = h * wear + wide * np.clip(dist[:, None] / 25, 0.15, 1) + clump * 0.0022 + grain * 0.0012

    mesh = bpy.data.meshes.new('sand')
    points = np.stack([x, y, z], -1).reshape(-1, 3).astype(np.float32)
    i = np.arange((rows - 1) * cols).reshape(rows - 1, cols)[:, :-1].ravel()
    quads = np.stack([i, i + 1, i + cols + 1, i + cols], -1).astype(np.int32)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set('co', points.ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index', quads.ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start', np.arange(len(quads), dtype=np.int32) * 4)
    mesh.update(calc_edges=True)
    mesh.shade_smooth()
    return mesh


sand = bpy.data.objects.new('sand', sand_mesh())
scene.collection.objects.link(sand)
look = bpy.data.materials.new('sand')
look.use_nodes = True
nodes, links = look.node_tree.nodes, look.node_tree.links
shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
shader.inputs['Roughness'].default_value = 0.92
shader.inputs['Specular IOR Level'].default_value = 0.25
where = nodes.new('ShaderNodeNewGeometry')
fine = nodes.new('ShaderNodeTexNoise')
fine.inputs['Scale'].default_value = 170
fine.inputs['Detail'].default_value = 3
shades = nodes.new('ShaderNodeValToRGB')
shades.color_ramp.elements[0].position, shades.color_ramp.elements[1].position = 0.3, 0.7
shades.color_ramp.elements[0].color = (0.50, 0.475, 0.43, 1)
shades.color_ramp.elements[1].color = (0.80, 0.775, 0.73, 1)
bump = nodes.new('ShaderNodeBump')
bump.inputs['Strength'].default_value = 0.35
bump.inputs['Distance'].default_value = 0.004
links.new(where.outputs['Position'], fine.inputs['Vector'])
links.new(fine.outputs[0], shades.inputs['Fac'])
links.new(fine.outputs[0], bump.inputs['Height'])
links.new(shades.outputs['Color'], shader.inputs['Base Color'])
links.new(bump.outputs['Normal'], shader.inputs['Normal'])
sand.data.materials.append(look)


# ---------- light ----------
lamp = bpy.data.lights.new('sun', 'SUN')
lamp.energy, lamp.color, lamp.angle = LIGHT['power'], LIGHT['sun'], math.radians(LIGHT['size'])
sun = bpy.data.objects.new('sun', lamp)
# It stands beyond the stones, low and to the right, so shadows run toward us.
sun.rotation_euler = Euler((math.radians(-(90 - LIGHT['high'])), 0, math.radians(LIGHT['side'])))
scene.collection.objects.link(sun)
world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
sky = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
sky.inputs['Color'].default_value = (*LIGHT['sky'], 1)
sky.inputs['Strength'].default_value = LIGHT['fill']


# ---------- camera and render ----------
cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
cam.data.sensor_fit = 'VERTICAL'
cam.data.angle_y = math.radians(frame['fov_y'])
cam.data.shift_x = -frame['left'] / 2 / frame['size'][1]
cam.matrix_world = view_matrix(frame)
scene.collection.objects.link(cam)
scene.camera = cam

prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'
prefs.get_devices()
for device in prefs.devices:
    device.use = True
r = scene.render
r.engine = 'CYCLES'
scene.cycles.device = 'GPU'
scene.cycles.samples = args.samples
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 6
r.resolution_x, r.resolution_y = (round(v * args.scale) for v in frame['size'])
r.film_transparent = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = LIGHT['exposure']

if args.plate == 'sand':
    for s in stones:
        s['object'].visible_camera = False
elif args.plate == 'stones':
    sand.is_holdout = True  # cuts each stone exactly where it meets the raked sand

r.image_settings.file_format = 'PNG' if args.plate == 'both' else 'WEBP'
r.image_settings.color_mode = 'RGBA'
r.image_settings.quality = 76
r.filepath = os.path.join(args.out, f'{args.frame}-{args.theme}-{args.plate}.' + ('png' if args.plate == 'both' else 'webp'))
bpy.ops.render.render(write_still=True)
