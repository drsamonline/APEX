import * as THREE from 'three'

/**
 * Post-processing.
 *
 * Bloom is the one effect the rest of the game is authored for: the visor, the
 * particle bursts and the water sheen are emissive above 1.0 and look flat
 * without it. The stack is the node pipeline rather than EffectComposer,
 * because the scene already renders through node materials and the composer
 * would need a parallel GLSL path.
 *
 * three renamed `PostProcessing` to `RenderPipeline` between releases, so both
 * are tried. If neither works the game renders direct — a missing bloom pass
 * must never take the scene with it.
 */

export interface PostStack {
  render(): void
  readonly enabled: boolean
  readonly reason: string
}

type Pipeline = { outputNode: unknown; render: () => void; dispose?: () => void }

export async function createPost(
  renderer: unknown,
  scene: THREE.Scene,
  camera: THREE.Camera
): Promise<PostStack | null> {
  try {
    const webgpu = (await import('three/webgpu')) as unknown as Record<string, any>
    const tsl = (await import('three/tsl')) as unknown as Record<string, any>
    const { bloom } = (await import('three/addons/tsl/display/BloomNode.js')) as unknown as {
      bloom: (node: unknown, strength?: number, radius?: number, threshold?: number) => unknown
    }

    const PipelineCtor = (webgpu.RenderPipeline ?? webgpu.PostProcessing) as
      | (new (renderer: unknown) => Pipeline)
      | undefined
    if (!PipelineCtor) throw new Error('no RenderPipeline in this three build')

    const passFn = (webgpu.pass ?? tsl.pass) as
      | ((scene: THREE.Scene, camera: THREE.Camera) => { getTextureNode(name?: string): unknown })
      | undefined
    if (typeof passFn !== 'function') throw new Error('no pass() in this three build')

    const pipeline = new PipelineCtor(renderer)
    const scenePass = passFn(scene, camera)
    const colour = scenePass.getTextureNode('output') as { add(other: unknown): unknown }
    const bloomPass = bloom(colour, 0.42, 0.55, 0.82)
    pipeline.outputNode = colour.add(bloomPass)

    return {
      enabled: true,
      reason: PipelineCtor === webgpu.RenderPipeline ? 'bloom via RenderPipeline' : 'bloom via PostProcessing',
      render: () => pipeline.render()
    }
  } catch (err) {
    console.warn(
      '[apex] node post pipeline unavailable, rendering direct:',
      err instanceof Error ? err.message : String(err)
    )
    return null
  }
}
