"""Bake CMU BVH locomotion into the existing GLB rigs without re-exporting their meshes.

Usage: blender -b --python scripts/bake_character_gaits.py -- <folder with CMU BVHs>
The captures are 35_01, 35_02, 35_19, 113_27 and 118_01 from the BVH conversion credited in
public/models/wooden_mannequin_attribution.txt. Use original assets as inputs
when iterating, or re-run on the outputs to replace the previously baked gait.
"""

import argparse
import json
import math
import struct
import sys
from pathlib import Path

from mathutils import Quaternion, Vector

MODELS = Path(__file__).resolve().parents[1] / 'public' / 'models'
UP = Vector((0, 1, 0))
AXES = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}


def read_bvh(path):
    hierarchy, timeline = path.read_text().split('MOTION', 1)
    joints = {}
    stack = []
    for line in hierarchy.splitlines():
        words = line.split()
        if not words:
            continue
        if words[0] in ('ROOT', 'JOINT'):
            name = words[1]
            parent = stack[-1] if stack else None
            joints[name] = [parent, None, None]
            stack.append(name)
        elif words[0] == 'End':
            stack.append(None)
        elif words[0] == '}':
            stack.pop()
        elif words[0] == 'OFFSET' and stack[-1]:
            joints[stack[-1]][1] = Vector(tuple(map(float, words[1:])))
        elif words[0] == 'CHANNELS':
            joints[stack[-1]][2] = words[2:]

    lines = timeline.strip().splitlines()
    dt = float(lines[1].split(':')[1])
    frames = []
    for line in lines[2:]:
        values = iter(map(float, line.split()))
        world = {}
        for name, (parent, offset, channels) in joints.items():
            position, rotation = offset.copy(), Quaternion()
            for channel in channels:
                value = next(values)
                axis = AXES[channel[0]]
                if channel.endswith('position'):
                    position += Vector(axis) * value
                else:
                    rotation = rotation @ Quaternion(axis, math.radians(value))
            if parent:
                ppos, prot = world[parent]
                position, rotation = ppos + prot @ position, prot @ rotation
            world[name] = position, rotation
        frames.append(world)
    return joints, frames, dt


def horizontal(v):
    return Vector((v.x, 0, v.z))


def heading(frames, first, last):
    return horizontal(frames[last]['Hips'][0] - frames[first]['Hips'][0]).normalized()


# Intervals start and end at successive left heel strikes. Use different takes
# and slightly different cadence for the residents instead of synchronised clones.
ASSETS = {
    'player_wooden': {
        'Walk': ('35_01', 144, 278), 'Run': ('35_19', 27, 114),
        'Wave': ('113_27', 56, 240), 'Jump': ('118_01', 400, 480),
    },
    'npc_elaine': {'Walk': ('35_02', 55, 192)},
    'npc_ed': {'Walk': ('35_01', 144, 278)},
    'npc_porl': {'Walk': ('35_02', 192, 327)},
}

BODY = {
    'Hips': ('DEF_hips', 'Hips'), 'Spine': ('DEF_body', 'Spine'),
    'Chest': ('DEF_chest', 'Spine1'), 'Neck': ('DEF_neck', 'Neck1'),
    'Head': ('DEF_head', 'Head'),
}
LIMBS = (
    ('UpperArm', 'DEF_upper_arm', 'Arm', 'LowerArm', 'ForeArm'),
    ('LowerArm', 'DEF_forearm', 'ForeArm', 'Hand', 'Hand'),
    ('Hand', 'DEF_hand', 'Hand', None, None),
    ('UpperLeg', 'DEF_thigh', 'UpLeg', 'LowerLeg', 'Leg'),
    ('LowerLeg', 'DEF_shin', 'Leg', 'Foot', 'Foot'),
    ('Foot', 'DEF_foot', 'Foot', None, None),
)


def xyzw(q):
    return (q.x, q.y, q.z, q.w)


def quaternion(values):
    x, y, z, w = values
    return Quaternion((w, x, y, z)).normalized()


def read_glb(path):
    data = path.read_bytes()
    jsize, = struct.unpack_from('<I', data, 12)
    doc = json.loads(data[20:20 + jsize])
    return doc, bytearray(data[28 + jsize:])


def write_glb(path, doc, buf):
    doc['buffers'][0]['byteLength'] = len(buf)
    header = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    header += b' ' * (-len(header) % 4)
    result = struct.pack('<4sII', b'glTF', 2, 28 + len(header) + len(buf))
    result += struct.pack('<I4s', len(header), b'JSON') + header
    result += struct.pack('<I4s', len(buf), b'BIN\0') + buf
    path.write_bytes(result)


class Rig:
    def __init__(self, doc, resident):
        self.nodes = doc['nodes']
        self.parents = {child: i for i, n in enumerate(self.nodes) for child in n.get('children', [])}
        ids = {n.get('name'): i for i, n in enumerate(self.nodes)}
        self.names = {name: ids[npc if resident else name] for name, (npc, _) in BODY.items()}
        for side in ('L', 'R'):
            self.names.update({f'{name}_{side}': ids[f'{npc}.{side}' if resident else f'{name}_{side}']
                               for name, npc, _, _, _ in LIMBS})
        self.rot = [quaternion(n.get('rotation', (0, 0, 0, 1))) for n in self.nodes]
        self.pos = [Vector(n.get('translation', (0, 0, 0))) for n in self.nodes]
        self.scale = [n.get('scale', (1, 1, 1))[0] for n in self.nodes]
        self.forward = Vector((0, 0, 1 if resident else -1))
        self.rest = self.world(self.rot, self.pos)
        self.resident = resident

    def world(self, rotations, positions):
        world = {}

        def resolve(i):
            if i not in world:
                p, q, scale = positions[i], rotations[i], self.scale[i]
                if i in self.parents:
                    pp, pq, ps = resolve(self.parents[i])
                    p, q, scale = pp + pq @ (p * ps), pq @ q, ps * scale
                world[i] = p, q, scale
            return world[i]

        for i in range(len(self.nodes)):
            resolve(i)
        return world

    def apply_global(self, desired):
        rotations = self.rot[:]
        cache = {}

        def resolve(i):
            if i not in cache:
                parent = resolve(self.parents[i]) if i in self.parents else Quaternion()
                if i in desired:
                    rotations[i] = parent.inverted() @ desired[i]
                cache[i] = parent @ rotations[i]
            return cache[i]

        for i in desired:
            resolve(i)
        return rotations

    def pos_at(self, name):
        return self.rest[self.names[name]][0]


def retarget(rig, joints, capture, first, last, step, clip):
    gait = clip in ('Walk', 'Run')
    if gait:
        forward = heading(capture, first, last)
    else:
        pre_action = capture[first - 10]
        across = pre_action['LeftUpLeg'][0] - pre_action['RightUpLeg'][0]
        forward = across.cross(UP).normalized()
    # Both coordinate systems are Y-up. Remove the recording's heading and
    # rotate it into the character's own forward direction.
    yaw = math.atan2(forward.cross(rig.forward).y, forward.dot(rig.forward))
    align = Quaternion(UP, yaw)
    align_inv = align.inverted()
    root_id = rig.names['Hips']
    _, parent_rot, parent_scale = rig.rest[rig.parents[root_id]]
    src_leg = joints['LeftLeg'][1].length + joints['LeftFoot'][1].length
    leg = (rig.pos_at('UpperLeg_L') - rig.pos_at('LowerLeg_L')).length
    leg += (rig.pos_at('LowerLeg_L') - rig.pos_at('Foot_L')).length
    unit = leg / src_leg
    count = round((last - first) * step * 30)
    samples = [round(first + (last - first) * i / count) for i in range(count + 1)]
    r0 = capture[first]['Hips'][0]
    r1 = capture[last]['Hips'][0]
    middle_y = sum(capture[f]['Hips'][0].y for f in samples) / len(samples)

    rotations = {i: [] for i in rig.names.values()}
    translations = []
    for i, frame in enumerate(samples):
        source = capture[frame]
        desired = {}
        for name, (_, src) in BODY.items():
            node = rig.names[name]
            q = align @ source[src][1] @ align_inv
            desired[node] = Quaternion().slerp(q, 0.72 if name in ('Neck', 'Head') else 0.90) @ rig.rest[node][1]
        for side, prefix in [('L', 'Left'), ('R', 'Right')]:
            for name, _, source_name, target_child, source_child in LIMBS:
                node = rig.names[f'{name}_{side}']
                src = prefix + source_name
                rest_position, rest_orientation, _ = rig.rest[node]
                q = align @ source[src][1] @ align_inv
                bind_alignment = Quaternion()
                if name == 'Hand':
                    # Hands use the forearm direction plus the captured wrist twist.
                    forearm = rig.pos_at(f'LowerArm_{side}')
                    target_dir = (rest_position - forearm).normalized()
                    source_dir = (align @ joints[src][1]).normalized()
                    bind_alignment = target_dir.rotation_difference(source_dir)
                elif target_child:
                    target_dir = (rig.pos_at(f'{target_child}_{side}') - rest_position).normalized()
                    source_dir = (align @ joints[prefix + source_child][1]).normalized()
                    bind_alignment = target_dir.rotation_difference(source_dir)
                if name in ('UpperArm', 'LowerArm', 'Hand') and side == 'R' and clip == 'Wave':
                    # The capture greets toward the camera. Open the arm to the
                    # side so it reads from behind, retaining the wrist timing.
                    hand_height = source['RightHand'][0].y - source['Hips'][0].y
                    lift = max(0, min(1, (hand_height + 1) / 5.5))
                    right = rig.forward.cross(UP)
                    if name == 'UpperArm':
                        target = (0.8 * right - 0.44 * UP + 0.3 * rig.forward).normalized()
                    else:
                        target = (0.28 * right + UP + 0.13 * rig.forward).normalized()
                    correction = (q @ source_dir).rotation_difference(target)
                    q = Quaternion().slerp(correction, lift * 0.72) @ q
                desired[node] = q @ bind_alignment @ rest_orientation

        pose = rig.apply_global(desired)
        offset = align @ (source['Hips'][0] - r0.lerp(r1, i / count)) * unit
        offset -= rig.forward * offset.dot(rig.forward)
        offset.y = (source['Hips'][0].y - middle_y) * unit

        if not gait:
            # The controller owns the jump trajectory. Apply the captured
            # limb motion without adding another vertical jump to the pelvis.
            translations.append(rig.pos[root_id])
            for node in rotations:
                rotations[node].append(pose[node])
            continue

        # Keep the lowest heel or ball of the foot near ground on walking
        # frames, after accounting for the difference between the two rigs.
        points = []
        world = rig.world(pose, rig.pos)
        for side in ('L', 'R'):
            foot = rig.names[f'Foot_{side}']
            base, bind, _ = rig.rest[foot]
            pos, rot, _ = world[foot]
            for along in (-0.075, 0.155):
                sole = rig.forward * (along * leg / 0.74) + Vector((0, -base.y, 0))
                points.append((pos + rot @ (bind.inverted() @ sole)).y)
        floor = min(points)
        if clip == 'Walk':  # A run retains the captured flight phase.
            offset.y = max(-0.15, min(0.13, -floor + 0.012))
        else:
            offset.y += max(0, -floor - offset.y)

        translations.append(rig.pos[root_id] + parent_rot.inverted() @ (offset / parent_scale))
        for node in rotations:
            rotations[node].append(pose[node])

    # Make the seam continuous while preserving the original stride away from
    # the seam. Correct quaternions on the rotation manifold, not as Euler angles.
    for node, values in rotations.items():
        start, end = values[0], values[-1]
        midpoint = start.slerp(end, 0.5)
        for i, value in enumerate(values):
            start_weight = max(0, 1 - i / 5) ** 2 if gait else 0
            end_weight = max(0, 1 - (count - i) / 5) ** 2 if gait else 0
            if start_weight:
                value = value @ Quaternion().slerp(start.inverted() @ midpoint, start_weight)
            elif end_weight:
                value = value @ Quaternion().slerp(end.inverted() @ midpoint, end_weight)
            value.normalize()
            if i and values[i - 1].dot(value) < 0:
                value.negate()
            values[i] = value
    start, end = translations[0], translations[-1]
    middle = start.lerp(end, 0.5)
    for i, value in enumerate(translations):
        translations[i] = value + (middle - start) * max(0, 1 - i / 5) ** 2
        translations[i] += (middle - end) * max(0, 1 - (count - i) / 5) ** 2

    duration = (last - first) * step
    speed = horizontal(r1 - r0).length * unit / duration
    if clip == 'Wave':
        # Preserve the standing pose and change the upper body's gesture only.
        rotations = {node: rotations[node] for part, node in rig.names.items()
                     if part in ('Spine', 'Chest', 'Neck', 'Head') or 'Arm' in part or 'Hand' in part}
        translations = None
    times = [duration * i / count for i in range(count + 1)]
    return times, rotations, translations, speed


def replace_motion(doc, buf, name, times, rotations, translations, root_id):
    anim = next(a for a in doc['animations'] if a['name'] == name)
    original = { (c['target']['node'], c['target']['path']): anim['samplers'][c['sampler']]
                 for c in anim['channels'] }
    reuse = anim.get('extras', {}).get('cmuGait', False)

    def accessor(values, kind, existing=None):
        floats = [n for row in values for n in row]
        raw = struct.pack(f'<{len(floats)}f', *floats)
        if existing is not None:
            view = doc['bufferViews'][doc['accessors'][existing]['bufferView']]
            if view['byteLength'] == len(raw):
                start = view.get('byteOffset', 0)
                buf[start:start + len(raw)] = raw
                if kind == 'SCALAR':
                    doc['accessors'][existing].update(min=[floats[0]], max=[floats[-1]])
                return existing
        view = len(doc['bufferViews'])
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(raw)})
        buf.extend(raw)
        result = len(doc['accessors'])
        entry = {'bufferView': view, 'componentType': 5126, 'count': len(values), 'type': kind}
        if kind == 'SCALAR':
            entry.update(min=[floats[0]], max=[floats[-1]])
        doc['accessors'].append(entry)
        return result

    first_channel = original[(root_id, 'rotation')]
    t = accessor([(v,) for v in times], 'SCALAR', first_channel['input'] if reuse else None)
    for (node, path), sampler in original.items():
        if path == 'rotation' and node in rotations:
            values, kind = [xyzw(q) for q in rotations[node]], 'VEC4'
        elif path == 'translation' and node == root_id and translations is not None:
            values, kind = translations, 'VEC3'
        else:
            continue
        out = accessor(values, kind, sampler['output'] if reuse else None)
        sampler.update(input=t, output=out, interpolation='LINEAR')
    anim.setdefault('extras', {})['cmuGait'] = True


def bake(folder, models):
    stems = {stem for clips in ASSETS.values() for stem, _, _ in clips.values()}
    source = {stem: read_bvh(folder / f'{stem}.bvh') for stem in stems}
    for asset, clips in ASSETS.items():
        path = models / f'{asset}.glb'
        doc, buf = read_glb(path)
        rig = Rig(doc, asset.startswith('npc_'))
        for name, (stem, first, last) in clips.items():
            joints, capture, step = source[stem]
            t, rotations, translations, speed = retarget(rig, joints, capture, first, last, step, name)
            replace_motion(doc, buf, name, t, rotations, translations, rig.names['Hips'])
            pace = f' @ {speed:.2f} m/s' if name in ('Walk', 'Run') else ''
            print(f'{asset}: {name} {t[-1]:.3f}s{pace} ({stem})')
        write_glb(path, doc, buf)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--models', type=Path, default=MODELS)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    bake(args.folder, args.models)
