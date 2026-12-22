import { EffectComposer, Bloom, Vignette, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

export function PostProcessing() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        mipmapBlur
        levels={4}
        resolutionScale={0.5}
        luminanceThreshold={1.15}
        luminanceSmoothing={0.2}
        intensity={0.45}
        radius={0.42}
      />
      <Vignette eskil={false} offset={0.28} darkness={0.38} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}