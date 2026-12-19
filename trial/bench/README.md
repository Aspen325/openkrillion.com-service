# Archive timing experiments

Only commit 038fb49 and its parent are application builds. This branch is a lab. Never merge the lab into main. The expired preview handler has been moved out of api and is included solely for reference. It ran from api/compare.mjs at 96bc0f0 under Vercel preview protection. Its baseline and Wasm modules are the adjacent trial/old and trial/wasm trees.

To repeat the experiment on Linux x86-64 use a clean temporary directory with the following siblings, Node 24.24, Python 3 and rustc 1.100.1 with the wasm32-unknown-unknown and x86_64-unknown-linux-musl targets installed. The only external archive used by the timing script is the pinned public October 20 edition. Remove the temporary directory including fixture.json when finished. Run the shell commands once in that disposable directory.

```sh
git clone https://github.com/Aspen325/openkrillion.com-service.git base
git -C base checkout 0f550dfab27c5d2da16f81059e90aa890eb2381d
git -C base worktree add ../next 038fb49b8702c359db91f000d8a9cfc0739fccfc
git -C base archive origin/perf/isolated-runtime-comparison trial/bench | tar x
mv trial/bench lab
node lab/pulse.mjs
python3 lab/collector.py
cd lab
rustc --target wasm32-unknown-unknown -O --crate-type cdylib -C strip=symbols distance.rs
rustc --target x86_64-unknown-linux-musl -C linker=rust-lld -O distance.rs
node kernel.mjs
./distance
bash setup.sh
node cold.mjs
mkdir ../fast
cp -r ../next/src ../next/public ../fast
sed -i 's/let cost = distance(a,b,limit,true);/let cost = fastCost(a,b,limit);/' ../fast/public/rules.mjs
cat fast.mjs >> ../fast/public/rules.mjs
node compare.mjs
```

The Wasm memory buffer is single-instance scratch for normalized ASCII words, each at most 256 bytes. The benchmark uses a synchronous caller and no re-entry. The native timer excludes data ingestion and HTTP. The pulse test simulates a single visible tab with a synthetic clock. The SQLite-compatible HTTP adapter test uses a fixed response and excludes transport. The room benchmark keeps the real batch timer and simulates only the database. Do not point write tests at a shared database.
