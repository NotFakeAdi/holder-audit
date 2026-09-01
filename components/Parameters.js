"use client";

import { PARAM_SPEC, DEFAULTS } from "@/lib/classify";

export default function Parameters({ open, params, onChange, onReset }) {
  if (!open) return null;

  const set = (key, value) => onChange({ ...params, [key]: value });

  return (
    <div className="params">
      <div className="params-head">
        <p>
          These are the rules the labels are built from. Nothing here is a fact about
          the chain, it is your definition of what counts as suspicious, so widen or
          tighten it until the labels match tokens whose outcome you already know.
        </p>
      </div>

      <div className="params-grid">
        {PARAM_SPEC.map((spec) => (
          <div className="param" key={spec.key}>
            <label htmlFor={spec.key}>
              <span>{spec.label}</span>
              <span className="val">
                {params[spec.key]}
                {spec.unit ? ` ${spec.unit}` : ""}
              </span>
            </label>
            <input
              id={spec.key}
              type="range"
              min={spec.min}
              max={spec.max}
              step={spec.step}
              value={params[spec.key]}
              onChange={(e) => set(spec.key, Number(e.target.value))}
            />
            <div className="help">{spec.help}</div>
          </div>
        ))}

        <div className="param">
          <label className="param-toggle" htmlFor="bundleRequireShared">
            <input
              id="bundleRequireShared"
              type="checkbox"
              checked={params.bundleRequireShared}
              onChange={(e) => set("bundleRequireShared", e.target.checked)}
            />
            <span>Bundles must also share a funder</span>
          </label>
          <div className="help">
            On a busy launch, unrelated buyers land in the same slot constantly.
            Requiring a shared funder removes almost all of that noise, at the cost
            of missing bundles funded from separate sources.
          </div>
        </div>
      </div>

      <div className="params-foot">
        <button
          type="button"
          className="linkish"
          onClick={() => onReset(DEFAULTS)}
          disabled={JSON.stringify(params) === JSON.stringify(DEFAULTS)}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  );
}
