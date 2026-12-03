import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, textureCompress } from "@gltf-transform/functions";
import sharp from "sharp";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// Usage: node scripts/pack-character.mjs [--as=walk] <idle.glb> [<walk.glb> [<run.glb>]] <out.glb>
// With one input, its clip is named "idle" (or whatever --as says, e.g. walk for a street extra).
// Merges a generated character's walk (and jog) clips into its idle file (same skeleton), keeps every clip in place
// (the game moves the character, not the clip), and shrinks the texture to 1024.
const args = process.argv.slice(2);
const asArg = args[0]?.startsWith("--as=") ? args.shift().slice(5) : "idle";
const outPath = args.pop();
const [idlePath, walkPath, runPath] = args;
const doc = await io.read(idlePath);
const extras = [...(walkPath ? [["walk", await io.read(walkPath)]] : []), ...(runPath ? [["run", await io.read(runPath)]] : [])];
const root = doc.getRoot();
const buf = root.listBuffers()[0];
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const copyAcc = (a) => doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buf);
root.listAnimations()[0].setName(asArg);
for (const [name, other] of extras) for (const anim of other.getRoot().listAnimations()) {
  const out = doc.createAnimation(name);
  for (const ch of anim.listChannels()) {
    const node = byName.get(ch.getTargetNode().getName());
    if (!node) continue;
    const s = ch.getSampler();
    const ns = doc.createAnimationSampler().setInput(copyAcc(s.getInput())).setOutput(copyAcc(s.getOutput())).setInterpolation(s.getInterpolation());
    out.addSampler(ns).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(ns));
  }
}
// In place: drop the hips' forward/sideways travel, keep its bob.
for (const anim of root.listAnimations())
  for (const ch of anim.listChannels()) {
    if (ch.getTargetPath() !== "translation" || ch.getTargetNode()?.getName() !== "Hips") continue;
    const out = ch.getSampler().getOutput();
    const a = out.getArray().slice();
    const x0 = a[0], z0 = a[2];
    for (let i = 0; i < a.length; i += 3) {
      a[i] = x0;
      a[i + 2] = z0;
    }
    out.setArray(a);
  }
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [1024, 1024], quality: 82 }));
await io.write(outPath, doc);
console.log("animations:", root.listAnimations().map((a) => a.getName()));
