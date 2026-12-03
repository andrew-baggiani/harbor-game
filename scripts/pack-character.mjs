import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, textureCompress } from "@gltf-transform/functions";
import sharp from "sharp";
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
// Usage: node scripts/pack-character.mjs <idle.glb> <walk.glb> <out.glb>
// Merges a generated character's walk clip into its idle file (same skeleton), shrinks the texture to 1024.
const [idlePath, walkPath, outPath] = process.argv.slice(2);
const doc = await io.read(idlePath);
const walk = await io.read(walkPath);
const root = doc.getRoot();
const buf = root.listBuffers()[0];
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
const copyAcc = (a) => doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setBuffer(buf);
root.listAnimations()[0].setName("idle");
for (const anim of walk.getRoot().listAnimations()) {
  const out = doc.createAnimation("walk");
  for (const ch of anim.listChannels()) {
    const node = byName.get(ch.getTargetNode().getName());
    if (!node) continue;
    const s = ch.getSampler();
    const ns = doc.createAnimationSampler().setInput(copyAcc(s.getInput())).setOutput(copyAcc(s.getOutput())).setInterpolation(s.getInterpolation());
    out.addSampler(ns).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(ns));
  }
}
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: "jpeg", resize: [1024, 1024], quality: 82 }));
await io.write(outPath, doc);
console.log("animations:", root.listAnimations().map((a) => a.getName()));
