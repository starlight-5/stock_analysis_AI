/** @type {import('next').NextConfig} */
const nextConfig = {
  // Alpha Vantage, 한투 API는 서버사이드에서만 호출
  // 환경변수가 클라이언트에 노출되지 않도록 주의

  // ONNX 런타임(WebAssembly)은 번들하지 않고 node_modules 에서 그대로 읽는다
  serverExternalPackages: ['onnxruntime-web'],
  // 모델 파일과 wasm 은 코드에서 경로로 읽으므로 함수 파일에 직접 넣는다 (서빙 모델 버전: src/lib/ml/model.ts)
  outputFileTracingIncludes: {
    '/api/cron/ml-daily': [
      './ml/artifacts/*_v1_m2.onnx',
      './ml/artifacts/norm_v1_m2.json',
      './node_modules/onnxruntime-web/dist/ort.node.min.mjs',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', // wasm 로더 (빠지면 'no available backend')
    ],
    '/api/admin/ml/**': [
      './ml/artifacts/*_v1_m2.onnx',
      './ml/artifacts/norm_v1_m2.json',
      './ml/artifacts/golden_v1_m2.json',
      './node_modules/onnxruntime-web/dist/ort.node.min.mjs',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', // wasm 로더 (빠지면 'no available backend')
    ],
  },
}

module.exports = nextConfig
