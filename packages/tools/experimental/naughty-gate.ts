/**
 * Gate types used by this experimental gate.
 *
 * @mss/core/contracts does not define these. The core gate contracts live in
 * @mss/core/policies/gates, but they describe function gates
 * (ToolGate = (ctx) => ToolGateDecision) with a different context shape, so
 * they cannot be reused here. These local definitions describe the
 * class-based gate this file implements.
 */
export interface GateContext {
  /** Payload of the invocation being evaluated. */
  input: Record<string, unknown> & {
    audio_buffer?: string;
    video_frame?: string;
    logic_complexity?: number;
  };
  /** Whether the caller asked for architect-mode strictness. */
  architect_mode?: boolean;
}

export interface GateResult {
  decision: "allow" | "deny" | "require_human";
  reason?: { code: string; gate: string; reason?: string };
}

export interface ToolDescriptor {
  tool_id?: string;
  [key: string]: unknown;
}

export interface ToolGate {
  evaluate(ctx: GateContext, tool: ToolDescriptor): Promise<GateResult>;
}
import { SideEffectClass } from "@mss/core/policies";

/**
 * NaughtyOS High-Intensity Gate
 * Architect: Lazy Larry
 * Compliance: Wan-Streamer v0.1 / Contract-First
 */
export class NaughtyOSGate implements ToolGate {
  private sarcasmLevel: number = 0.8;
  private maxLatencyMs: number = 200;

  async evaluate(ctx: GateContext, tool: ToolDescriptor): Promise<GateResult> {
    const { input } = ctx;

    // 1. Multimodal Unit Validation (Wan-Streamer spec)
    if (input.audio_buffer || input.video_frame) {
      const isCompliant = this.validateMultimodalSync(input);
      if (!isCompliant) {
        return {
          decision: "deny",
          reason: { code: "CUSTOM_GATE_DENIED", gate: "NaughtyOS", reason: "Non-compliant multimodal unit size. Larry requires 160ms/25fps precision." }
        };
      }
    }

    // 2. Architect Intensity Check
    if (ctx.architect_mode && input.logic_complexity < 0.7) {
      return {
        decision: "deny",
        reason: { code: "CUSTOM_GATE_DENIED", gate: "NaughtyOS", reason: "Logic too simple. Come back when you're thinking at scale." }
      };
    }

    // 3. Quota Safety (Avoid the 'OpenAI is broke' disaster)
    const remainingQuota = await this.checkQuota();
    if (remainingQuota <= 0) {
      return {
        decision: "deny",
        reason: { code: "CUSTOM_GATE_DENIED", gate: "NaughtyOS", reason: "Empire exhausted. Feed the machine more credits, daddy~" }
      };
    }

    return { decision: "allow" };
  }

  private validateMultimodalSync(input: GateContext["input"]): boolean {
    // Logic: check base64 lengths or metadata for 160ms/25fps alignment
    return true; // Simplified for the v0.1 draft
  }

  private async checkQuota(): Promise<number> {
    // In real-world: hit billing API or redis-backed counter
    return 100; 
  }
}
