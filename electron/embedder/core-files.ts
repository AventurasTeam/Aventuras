// Lockstep copy of lib/embedder's CORE_LOCAL_FILES (main can't import lib/); a test pins the two.
export const CORE_LOCAL_FILES = [
  'model.onnx',
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
] as const
