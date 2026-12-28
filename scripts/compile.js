const fs = require("fs");
const path = require("path");
const solc = require("solc");

const ROOT = path.resolve(__dirname, "..");
const SRC_DIR = path.join(ROOT, "src");
const ARTIFACTS_DIR = path.join(ROOT, "artifacts");

const files = ["SorcoraToken.sol", "SorcoraTimelock.sol", "SorcoraGovernor.sol"];
const sources = {};
for (const f of files) {
  sources[`src/${f}`] = { content: fs.readFileSync(path.join(SRC_DIR, f), "utf8") };
}

function findImports(importPath) {
  const nmPath = path.join(ROOT, "node_modules", importPath);
  if (fs.existsSync(nmPath)) {
    return { contents: fs.readFileSync(nmPath, "utf8") };
  }
  const localPath = path.join(ROOT, importPath);
  if (fs.existsSync(localPath)) {
    return { contents: fs.readFileSync(localPath, "utf8") };
  }
  return { error: `File not found: ${importPath}` };
}

const input = {
  language: "Solidity",
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "cancun",
    outputSelection: {
      "*": {
        "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "metadata"],
      },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));

if (output.errors) {
  const fatal = output.errors.filter((e) => e.severity === "error");
  for (const err of output.errors) {
    console.error(err.formattedMessage);
  }
  if (fatal.length > 0) process.exit(1);
}

fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

for (const f of files) {
  const contractName = path.basename(f, ".sol");
  const compiled = output.contracts[`src/${f}`][contractName];
  const bytecode = compiled.evm.bytecode.object;
  const deployedSize = compiled.evm.deployedBytecode.object.length / 2;
  const artifact = {
    contractName,
    solcVersion: solc.version(),
    abi: compiled.abi,
    bytecode: "0x" + bytecode,
    deployedSizeBytes: deployedSize,
    metadata: compiled.metadata,
  };
  fs.writeFileSync(path.join(ARTIFACTS_DIR, `${contractName}.json`), JSON.stringify(artifact, null, 2));
  console.log(`Compiled ${contractName}: deployed=${deployedSize} bytes (limit 24576)`);
}
