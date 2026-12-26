export {
  b64u,
  fromB64u,
  utf8,
  hex,
  wipe,
} from "./encoding";
export {
  KDF_DEFAULTS,
  assertKdfFloor,
  randomSalt,
  deriveMaster,
  deriveLogin,
  type KdfParams,
} from "./kdf";
export {
  newVaultSecret,
  openVault,
  wrapSecret,
  unwrapSecret,
  vaultProof,
  type Vault,
} from "./vault";
export {
  newRecoveryKey,
  formatRecoveryKey,
  parseRecoveryKey,
  recoveryKeys,
  proofHash,
} from "./recovery";
export {
  sealJson,
  openJson,
  sealBytes,
  openBytes,
  extId,
  docAad,
  type DocMeta,
} from "./seal";
export {
  handoffKeys,
  sealHandoff,
  openHandoff,
  validHandoffKey,
} from "./handoff";
