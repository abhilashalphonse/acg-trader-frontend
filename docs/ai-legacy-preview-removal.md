# Retire the legacy AI preview

The staff-preview capability and live runtime entitlement are distinct. A preview-eligible account can have no authorized runtime (including after an approval expires). NativeAiChat previously rendered an obsolete draft-only interface in that case.

The old production fallback JSX is removed. The modern workspace component now renders its unavailable state without sending requests, exposing a false connected model, enabling context sharing or allowing submission. Existing authenticated WORKSPACE_CHAT and explicitly authorized historical/education pilot modes keep their current capabilities. Development-only synthetic report and isolated test fixtures remain gated by import.meta.env.DEV.

This change does not modify server entitlements, expiry, membership, API keys, provider access or execution authorization. Restoring a disabled runtime requires separate authorized backend verification. Desktop and mobile browser acceptance must pass before merging.
