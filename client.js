window.__ModuleLoader__.load({
  id: "dsh-qq",
  factory: (require) => {
    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect } = React;
    const API = "/dsh-qq/api/config";

    const CSS = `
.dsh_qq_root{box-sizing:border-box;width:100%;max-width:820px;margin:0 auto;padding:8px 0 32px;color:var(--dsw-alias-label-primary);font-size:var(--dsw-font-s-14,14px);line-height:1.5}
.dsh_qq_root *{box-sizing:border-box}
.dsh_qq_intro{font-size:var(--dsw-font-xs-13,13px);color:var(--dsw-alias-label-secondary);margin:0 0 16px;line-height:1.6}
.dsh_qq_section{padding:24px 0;border-top:1px solid var(--dsw-alias-border-l2);display:flex;flex-direction:column;gap:16px}
.dsh_qq_section:first-of-type{border-top:0;padding-top:8px}
.dsh_qq_section_head{display:flex;flex-direction:column;gap:8px}
.dsh_qq_section_title{margin:0;font-size:var(--dsw-font-s-strong-14,14px);font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh_qq_section_desc{margin:0;font-size:var(--dsw-font-xxs-12,12px);color:var(--dsw-alias-label-secondary);line-height:1.6}
.dsh_qq_row{display:grid;grid-template-columns:minmax(160px,248px) minmax(0,1fr);gap:24px;align-items:center}
.dsh_qq_row_top{align-items:start}
.dsh_qq_row_label{display:flex;flex-direction:column;gap:8px;min-width:0}
.dsh_qq_label{font-size:var(--dsw-font-xs-13,13px);color:var(--dsw-alias-label-primary)}
.dsh_qq_hint{font-size:var(--dsw-font-xxs-12,12px);color:var(--dsw-alias-label-secondary);line-height:1.5}
.dsh_qq_input,.dsh_qq_textarea{width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:var(--dsw-font-xs-13,13px);outline:none;padding:0 8px;transition:border-color .12s}
.dsh_qq_input{height:32px}
.dsh_qq_textarea{min-height:64px;padding:8px;resize:vertical;line-height:1.5;display:block}
.dsh_qq_input:focus,.dsh_qq_textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.dsh_qq_input:disabled,.dsh_qq_textarea:disabled{opacity:.55;cursor:not-allowed}
.dsh_qq_input_bad,.dsh_qq_input_bad:focus{border-color:var(--dsw-alias-state-error-primary)}
.dsh_qq_inline{display:flex;align-items:center;gap:8px;min-height:32px;min-width:0}
.dsh_qq_inline_wrap{flex-wrap:wrap}
.dsh_qq_inline_text{font-size:var(--dsw-font-xs-13,13px);color:var(--dsw-alias-label-primary)}
.dsh_qq_check{width:16px;height:16px;margin:0;accent-color:var(--dsw-alias-brand-primary);flex:none}
.dsh_qq_switch{position:relative;width:36px;height:20px;padding:0;border:0;border-radius:999px;background:var(--dsw-alias-border-l2);cursor:pointer;flex:none;transition:background .15s}
.dsh_qq_switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}
.dsh_qq_switch:disabled{opacity:.5;cursor:not-allowed}
.dsh_qq_switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh_qq_switch_thumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);transition:transform .15s}
.dsh_qq_switch[aria-checked="true"] .dsh_qq_switch_thumb{transform:translateX(16px)}
.dsh_qq_num{max-width:200px}
.dsh_qq_theme_row{display:flex;gap:8px}
.dsh_qq_theme_opt{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 16px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:var(--dsw-font-xs-13,13px);cursor:pointer;transition:border-color .12s,color .12s}
.dsh_qq_theme_opt:hover{border-color:var(--dsw-alias-label-secondary)}
.dsh_qq_theme_opt[aria-checked="true"]{border-color:var(--dsw-alias-brand-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dsh_qq_theme_opt:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh_qq_theme_icon{width:16px;height:16px;flex:none;display:block}
.dsh_qq_banner{padding:8px 16px;border-radius:6px;font-size:var(--dsw-font-xs-13,13px);line-height:1.6;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);margin:0 0 8px;white-space:pre-wrap}
.dsh_qq_banner_error{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dsh_qq_banner_success{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.dsh_qq_banner_warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
.dsh_qq_footer{position:sticky;bottom:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 0;margin-top:8px;border-top:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-base))}
.dsh_qq_footer_info{font-size:var(--dsw-font-xxs-12,12px);color:var(--dsw-alias-label-secondary);min-width:0;line-height:1.5}
.dsh_qq_actions{display:flex;align-items:center;gap:8px;flex:none}
.dsh_qq_btn{height:32px;padding:0 16px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:var(--dsw-font-xs-13,13px);cursor:pointer;white-space:nowrap}
.dsh_qq_btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsh_qq_btn:disabled{opacity:.5;cursor:default}
.dsh_qq_btn_primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:var(--dsw-alias-label-primary-foreground,#fff)}
.dsh_qq_btn_primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary))}
.dsh_qq_btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh_qq_overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.32)}
.dsh_qq_dialog{width:100%;max-width:440px;display:flex;flex-direction:column;gap:16px;padding:24px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));box-shadow:var(--dsw-shadow-lv3);color:var(--dsw-alias-label-primary)}
.dsh_qq_dialog_title{margin:0;font-size:var(--dsw-font-s-strong-14,14px);font-weight:600}
.dsh_qq_dialog_body{margin:0;font-size:var(--dsw-font-xs-13,13px);line-height:1.6;color:var(--dsw-alias-label-secondary);word-break:break-word}
.dsh_qq_dialog_actions{display:flex;justify-content:flex-end;gap:8px}
.dsh_qq_loading{display:flex;flex-direction:column;gap:24px;padding:16px 0}
.dsh_qq_skeleton{height:32px;border-radius:6px;background:var(--dsw-alias-border-l2);opacity:.45}
.dsh_qq_loading_text{font-size:var(--dsw-font-xs-13,13px);color:var(--dsw-alias-label-secondary)}
@media(max-width:640px){.dsh_qq_row{grid-template-columns:1fr;gap:8px}.dsh_qq_footer{flex-wrap:wrap}.dsh_qq_actions{width:100%;justify-content:flex-end}}
`;

    function split_list(value) {
      return String(value ?? "").split(/[,，、\n]+/).map(item => item.trim()).filter(Boolean);
    }

    function to_draft(values) {
      const v = values;
      return {
        onebot: { url: v.onebot.url, botUin: v.onebot.botUin },
        access: {
          owners: (v.access.owners || []).join(", "),
          groups: (v.access.groups || []).join(", "),
          triggerNames: (v.access.triggerNames || []).join(", "),
        },
        quietHours: { ...v.quietHours },
        reply: { ...v.reply },
        render: { ...v.render },
        wake: {
          ...v.wake,
          sleep: { ...(v.wake.sleep || {}) },
          on: (v.wake.on || []).join(", "),
          log: (v.wake.log || []).join(", "),
        },
        randomWake: { ...v.randomWake },
        persona: v.persona,
        workspaceRoot: v.workspaceRoot,
        personasRoot: v.personasRoot,
        stickers: { ...v.stickers },
        stickerEmbed: { ...v.stickerEmbed },
        caption: { ...v.caption },
      };
    }

    function Switch({ checked, onChange, label, disabled }) {
      return h("button", {
        type: "button",
        role: "switch",
        "aria-checked": checked,
        "aria-label": label,
        disabled: !!disabled,
        className: "dsh_qq_switch",
        onClick: () => onChange(!checked),
      }, h("span", { className: "dsh_qq_switch_thumb" }));
    }

    function ThemeIcon({ name }) {
      const common = {
        className: "dsh_qq_theme_icon",
        viewBox: "0 0 16 16",
        width: 16,
        height: 16,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
      };
      if (name === "dark") {
        return h("svg", common, h("path", { d: "M13.6 9.8A5.6 5.6 0 0 1 6.2 2.4a5.6 5.6 0 1 0 7.4 7.4Z" }));
      }
      return h("svg", common,
        h("circle", { cx: 8, cy: 8, r: 2.9 }),
        h("path", { d: "M8 1.2v1.5M8 13.3v1.5M1.2 8h1.5M13.3 8h1.5M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M12.8 3.2l-1.1 1.1M4.3 11.7l-1.1 1.1" })
      );
    }

    const RENDER_THEMES = [
      { value: "light", label: "浅色" },
      { value: "dark", label: "深色" },
    ];

    function Row({ label, hint, error, top, children }) {
      return h("div", { className: `dsh_qq_row${top ? " dsh_qq_row_top" : ""}` },
        h("div", { className: "dsh_qq_row_label" },
          h("span", { className: "dsh_qq_label" }, label),
          hint ? h("span", { className: "dsh_qq_hint" }, hint) : null
        ),
        h("div", { style: { minWidth: 0 } },
          children,
          error ? h("div", { className: "dsh_qq_hint", style: { color: "var(--dsw-alias-state-error-primary)", marginTop: "8px" } }, error) : null
        )
      );
    }

    function Section({ title, desc, children }) {
      return h("section", { className: "dsh_qq_section" },
        h("div", { className: "dsh_qq_section_head" },
          h("h3", { className: "dsh_qq_section_title" }, title),
          desc ? h("p", { className: "dsh_qq_section_desc" }, desc) : null
        ),
        children
      );
    }

    function Input({ value, onChange, disabled, bad, type, placeholder, mono, ariaLabel }) {
      return h("input", {
        type: type || "text",
        className: `dsh_qq_input${bad ? " dsh_qq_input_bad" : ""}`,
        style: mono ? { fontFamily: "var(--dsw-font-mono,monospace)" } : undefined,
        value: value ?? "",
        disabled: !!disabled,
        placeholder: placeholder || "",
        "aria-label": ariaLabel,
        autoComplete: "off",
        spellCheck: false,
        onChange: (event) => onChange(event.target.value),
      });
    }

    function Textarea({ value, onChange, placeholder, ariaLabel }) {
      return h("textarea", {
        className: "dsh_qq_textarea",
        value: value ?? "",
        placeholder: placeholder || "",
        "aria-label": ariaLabel,
        spellCheck: false,
        onChange: (event) => onChange(event.target.value),
      });
    }

    function QqConfigSection() {
      const [data, set_data] = useState(null);
      const [draft, set_draft] = useState(null);
      const [token, set_token] = useState("");
      const [clear_token, set_clear_token] = useState(false);
      const [loading, set_loading] = useState(true);
      const [saving, set_saving] = useState(false);
      const [load_error, set_load_error] = useState("");
      const [error, set_error] = useState("");
      const [field_error, set_field_error] = useState("");
      const [notice, set_notice] = useState(null);
      const [confirm_groups, set_confirm_groups] = useState(null);

      async function load() {
        set_loading(true);
        set_load_error("");
        set_error("");
        set_field_error("");
        set_notice(null);
        try {
          const response = await fetch(API, { credentials: "same-origin", cache: "no-store" });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
          set_data(payload);
          set_draft(to_draft(payload.values));
          set_token("");
          set_clear_token(false);
        } catch (cause) {
          set_load_error(cause && cause.message ? cause.message : "网络错误");
        } finally {
          set_loading(false);
        }
      }

      useEffect(() => { load(); }, []);

      function clear_messages() {
        set_notice(null);
        set_error("");
        set_field_error("");
      }

      function patch(section, key, value) {
        clear_messages();
        set_draft(prev => ({ ...prev, [section]: { ...prev[section], [key]: value } }));
      }

      function patch_top(key, value) {
        clear_messages();
        set_draft(prev => ({ ...prev, [key]: value }));
      }

      function patch_sleep(key, value) {
        clear_messages();
        set_draft(prev => ({
          ...prev,
          wake: { ...prev.wake, sleep: { ...prev.wake.sleep, [key]: value } },
        }));
      }

      if (loading) {
        return h("div", { className: "dsh_qq_root" },
          h("style", null, CSS),
          h("div", { className: "dsh_qq_loading" },
            h("span", { className: "dsh_qq_loading_text" }, "正在读取 QQ 配置…"),
            h("div", { className: "dsh_qq_skeleton", style: { width: "40%" } }),
            h("div", { className: "dsh_qq_skeleton" }),
            h("div", { className: "dsh_qq_skeleton", style: { width: "72%" } }),
            h("div", { className: "dsh_qq_skeleton" })
          )
        );
      }

      if (load_error || !data || !draft) {
        return h("div", { className: "dsh_qq_root" },
          h("style", null, CSS),
          h("div", { className: "dsh_qq_banner dsh_qq_banner_error" }, `读取配置失败：${load_error || "未知错误"}`),
          h("div", { className: "dsh_qq_actions" }, h("button", { type: "button", className: "dsh_qq_btn", onClick: load }, "重试"))
        );
      }

      const original = to_draft(data.values);
      const dirty = JSON.stringify(draft) !== JSON.stringify(original) || token !== "" || clear_token;
      const bad = (name) => field_error === name;
      const field_hint = (name) => (bad(name) ? error : "");

      async function save_now() {
        set_saving(true);
        clear_messages();
        try {
          const body = {
            ...draft,
            onebot: { ...draft.onebot },
          };
          if (clear_token) body.clearToken = true;
          else if (token.trim() !== "") body.onebot.token = token;
          const response = await fetch(API, {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json", "x-requested-with": "dsh-qq" },
            body: JSON.stringify(body),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) {
            set_error(payload.error || `保存失败（HTTP ${response.status}）`);
            set_field_error(typeof payload.field === "string" ? payload.field : "");
            return;
          }
          set_data({ values: payload.values, meta: payload.meta });
          set_draft(to_draft(payload.values));
          set_token("");
          set_clear_token(false);
          if (payload.changed && payload.changed.reload_required) {
            set_notice({ kind: "warn", text: "已写入 config.json。连接、表情检索或表情描述配置有变更，需要重启 DSH 后生效。" });
          } else if (payload.changed && payload.changed.hot_changed) {
            set_notice({ kind: "success", text: "已写入 config.json，约 5 秒内热加载生效。" });
          } else {
            set_notice({ kind: "info", text: "已写入 config.json，配置没有变化。" });
          }
        } catch (cause) {
          set_error(`保存失败：${cause && cause.message ? cause.message : "网络错误"}`);
        } finally {
          set_saving(false);
        }
      }

      function request_save() {
        clear_messages();
        const before_groups = new Set(data.values.access.groups || []);
        const added = split_list(draft.access.groups).filter(item => !before_groups.has(item));
        if (added.length > 0) {
          set_confirm_groups(added);
          return;
        }
        save_now();
      }

      const token_status = data.meta.token_source === "config"
        ? "config.json 中已写入令牌（不显示原值）。"
        : data.meta.token_source === "snowluma"
          ? "当前使用 SnowLuma 自动读取的令牌（不显示原值）。"
          : "未检测到令牌；若 OneBot 端要求鉴权，连接会被拒绝。";

      return h("div", { className: "dsh_qq_root" },
        h("style", null, CSS),
        h("p", { className: "dsh_qq_intro" },
          "这里读写 dsh-qq 的 config.json；令牌不回显。"
        ),

        error && field_error === "" ? h("div", { className: "dsh_qq_banner dsh_qq_banner_error", role: "alert" }, error) : null,
        notice ? h("div", {
          className: `dsh_qq_banner ${notice.kind === "error" ? "dsh_qq_banner_error" : notice.kind === "success" ? "dsh_qq_banner_success" : notice.kind === "warn" ? "dsh_qq_banner_warn" : ""}`,
          role: "status",
        }, notice.text) : null,

        h(Section, { title: "连接与身份", desc: "修改连接地址、机器人 QQ 号或令牌后需要重启 DSH。" },
          h(Row, { label: "OneBot 地址", hint: "WebSocket，ws:// 或 wss://", error: field_hint("onebot.url") },
            h(Input, { value: draft.onebot.url, mono: true, bad: bad("onebot.url"), ariaLabel: "OneBot 地址", onChange: value => patch("onebot", "url", value) })
          ),
          h(Row, { label: "机器人 QQ 号", hint: "5–12 位数字", error: field_hint("onebot.botUin") },
            h(Input, { value: draft.onebot.botUin, mono: true, bad: bad("onebot.botUin"), ariaLabel: "机器人 QQ 号", onChange: value => patch("onebot", "botUin", value) })
          ),
          h(Row, { label: "OneBot 令牌", hint: token_status, error: field_hint("onebot.token") },
            h("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } },
              h(Input, {
                type: "password",
                value: token,
                disabled: clear_token,
                placeholder: data.meta.token_in_config ? "留空保持不变" : "留空则不写入 token",
                ariaLabel: "OneBot 令牌",
                onChange: (value) => { clear_messages(); set_token(value); if (value !== "") set_clear_token(false); },
              }),
              data.meta.token_in_config ? h("label", { className: "dsh_qq_inline" },
                h("input", {
                  type: "checkbox",
                  className: "dsh_qq_check",
                  checked: clear_token,
                  onChange: (event) => { clear_messages(); set_clear_token(event.target.checked); if (event.target.checked) set_token(""); },
                }),
                h("span", { className: "dsh_qq_hint" }, "清除 config.json 中的令牌（清除后可能回退到 SnowLuma 自动读取）")
              ) : null
            )
          )
        ),

        h(Section, { title: "访问与触发", desc: "名单按 QQ 号填写，用英文逗号或换行分隔。", },
          h(Row, { label: "主人 QQ 号", hint: "可私聊、可下发主人指令", error: field_hint("access.owners") },
            h(Textarea, { value: draft.access.owners, placeholder: "例如 123456789", ariaLabel: "主人 QQ 号", onChange: value => patch("access", "owners", value) })
          ),
          h(Row, { label: "群白名单", hint: "留空则不响应任何群", error: field_hint("access.groups") },
            h(Textarea, { value: draft.access.groups, placeholder: "每行一个群号，或逗号分隔", ariaLabel: "群白名单", onChange: value => patch("access", "groups", value) })
          ),
          h(Row, { label: "触发词", hint: "群聊里只有 @机器人 或匹配触发词才会唤醒；留空则只响应 @", error: field_hint("access.triggerNames") },
            h(Textarea, { value: draft.access.triggerNames, placeholder: "例如 小助手, 在吗", ariaLabel: "触发词", onChange: value => patch("access", "triggerNames", value) })
          )
        ),

        h(Section, { title: "免打扰", desc: "时段内不主动唤醒；开始时间晚于结束时间表示跨午夜。", },
          h(Row, { label: "免打扰开关", error: field_hint("quietHours.enabled") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.quietHours.enabled, label: "免打扰开关", onChange: value => patch("quietHours", "enabled", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.quietHours.enabled ? "已启用" : "已关闭")
            )
          ),
          h(Row, { label: "开始时间", hint: "24 小时制 HH:MM", error: field_hint("quietHours.start") },
            h("div", { className: "dsh_qq_inline" },
              h(Input, { type: "time", value: draft.quietHours.start, disabled: !draft.quietHours.enabled, bad: bad("quietHours.start"), ariaLabel: "免打扰开始时间", onChange: value => patch("quietHours", "start", value) })
            )
          ),
          h(Row, { label: "结束时间", hint: "24 小时制 HH:MM", error: field_hint("quietHours.end") },
            h("div", { className: "dsh_qq_inline" },
              h(Input, { type: "time", value: draft.quietHours.end, disabled: !draft.quietHours.enabled, bad: bad("quietHours.end"), ariaLabel: "免打扰结束时间", onChange: value => patch("quietHours", "end", value) })
            )
          ),
          h(Row, { label: "睡前与醒后唤醒", hint: "按上方免打扰的开始和结束时间触发", error: field_hint("wake.sleep.enabled") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.wake.sleep.enabled, label: "睡前与醒后唤醒", onChange: value => patch_sleep("enabled", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.wake.sleep.enabled ? "已启用" : "已关闭")
            )
          ),
          h(Row, { label: "睡前提前", hint: "分钟，0–240；在睡眠开始前道晚安", error: field_hint("wake.sleep.bedBeforeMinutes") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" },
                h(Input, { type: "number", value: draft.wake.sleep.bedBeforeMinutes, disabled: !draft.wake.sleep.enabled, bad: bad("wake.sleep.bedBeforeMinutes"), ariaLabel: "睡前提前分钟", onChange: value => patch_sleep("bedBeforeMinutes", value) })
              ),
              h("span", { className: "dsh_qq_hint" }, "分钟")
            )
          ),
          h(Row, { label: "醒后延迟", hint: "分钟，0–240；在起床时间后问早", error: field_hint("wake.sleep.wakeAfterMinutes") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" },
                h(Input, { type: "number", value: draft.wake.sleep.wakeAfterMinutes, disabled: !draft.wake.sleep.enabled, bad: bad("wake.sleep.wakeAfterMinutes"), ariaLabel: "醒后延迟分钟", onChange: value => patch_sleep("wakeAfterMinutes", value) })
              ),
              h("span", { className: "dsh_qq_hint" }, "分钟")
            )
          )
        ),

        h(Section, { title: "回复与分段", desc: "回复会按字数和气泡数拆成多条 QQ 消息。", },
          h(Row, { label: "单条字数上限", hint: "100–4000 字", error: field_hint("reply.chunkChars") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.reply.chunkChars, bad: bad("reply.chunkChars"), ariaLabel: "单条字数上限", onChange: value => patch("reply", "chunkChars", value) })),
              h("span", { className: "dsh_qq_hint" }, "字")
            )
          ),
          h(Row, { label: "最大气泡数", hint: "1–20 条", error: field_hint("reply.maxBubbles") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.reply.maxBubbles, bad: bad("reply.maxBubbles"), ariaLabel: "最大气泡数", onChange: value => patch("reply", "maxBubbles", value) })),
              h("span", { className: "dsh_qq_hint" }, "条")
            )
          ),
          h(Row, { label: "Markdown 转纯文本", hint: "开启后去掉 Markdown 标记再分段发送，下面的长回复图片不生效；关闭后保留 Markdown，长回复才会渲染成图片", error: field_hint("reply.plainMarkdown") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.reply.plainMarkdown, label: "Markdown 转纯文本", onChange: value => patch("reply", "plainMarkdown", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.reply.plainMarkdown ? "已开启" : "已关闭")
            )
          ),
          h(Row, { label: "单轮收尾超时", hint: "模型输出长时间中断后强制收尾；0 表示不启用（默认）。设置后单位为毫秒，最大 3600000。", error: field_hint("reply.turnTimeoutMs") },
            h("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } },
              h("label", { className: "dsh_qq_inline" },
                h("input", {
                  type: "checkbox",
                  className: "dsh_qq_check",
                  checked: Number(draft.reply.turnTimeoutMs) > 0,
                  onChange: (event) => patch("reply", "turnTimeoutMs", event.target.checked ? 600000 : 0),
                }),
                h("span", { className: "dsh_qq_inline_text" }, "启用收尾超时")
              ),
              Number(draft.reply.turnTimeoutMs) > 0
                ? h("div", { className: "dsh_qq_inline" },
                    h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.reply.turnTimeoutMs, bad: bad("reply.turnTimeoutMs"), ariaLabel: "单轮收尾超时毫秒", onChange: value => patch("reply", "turnTimeoutMs", value) })),
                    h("span", { className: "dsh_qq_hint" }, "毫秒")
                  )
                : null
            )
          )
        ),

        h(Section, { title: "长回复图片", desc: "关闭「Markdown 转纯文本」后，超过最大气泡数的回复会渲染成图片发到 QQ；这里设置开关与图片的主题、排版。保存后约 5 秒内热加载生效。", },
          h(Row, { label: "Markdown 转纯文本", hint: "开启后去掉 Markdown 标记再分段发送，本区图片设置不生效；关闭后保留 Markdown，长回复才会渲染成图片", error: field_hint("reply.plainMarkdown") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.reply.plainMarkdown, label: "Markdown 转纯文本", onChange: value => patch("reply", "plainMarkdown", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.reply.plainMarkdown ? "已开启（仅纯文本）" : "已关闭（图片生效）")
            )
          ),
          h(Row, { label: "主题预设", hint: "浅色白底，深色黑底；只换配色，排版一致", error: field_hint("render.theme") },
            h("div", { className: "dsh_qq_theme_row", role: "radiogroup", "aria-label": "主题预设" },
              RENDER_THEMES.map(option => h("button", {
                key: option.value,
                type: "button",
                role: "radio",
                "aria-checked": draft.render.theme === option.value,
                className: "dsh_qq_theme_opt",
                onClick: () => patch("render", "theme", option.value),
              }, h(ThemeIcon, { name: option.value }), h("span", null, option.label)))
            )
          ),
          h(Row, { label: "图片宽度", hint: "480–2400 像素，默认 820", error: field_hint("render.width") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.render.width, bad: bad("render.width"), ariaLabel: "图片宽度像素", onChange: value => patch("render", "width", value) })),
              h("span", { className: "dsh_qq_hint" }, "px")
            )
          ),
          h(Row, { label: "分页", hint: "开启：每张不超过最大高度，按标题整节分页；关闭：整篇渲染成一张长图（QQ 可能压成缩略图）", error: field_hint("render.paginate") },
            h(Switch, { checked: draft.render.paginate !== false, label: "按标题分页", onChange: value => patch("render", "paginate", value) })
          ),
          h(Row, { label: "每张最大高度", hint: "400–3000 像素，默认 1100；仅分页开启时生效", error: field_hint("render.maxPageHeight") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.render.maxPageHeight, bad: bad("render.maxPageHeight"), ariaLabel: "每张最大高度像素", onChange: value => patch("render", "maxPageHeight", value) })),
              h("span", { className: "dsh_qq_hint" }, "px")
            )
          ),
          h(Row, { label: "正文字号", hint: "16–40 像素，默认 24；中文笔画小容易糊，建议不低于 24", error: field_hint("render.fontSize") },
            h("div", { className: "dsh_qq_inline" },
              h("div", { className: "dsh_qq_num" }, h(Input, { type: "number", value: draft.render.fontSize, bad: bad("render.fontSize"), ariaLabel: "正文字号像素", onChange: value => patch("render", "fontSize", value) })),
              h("span", { className: "dsh_qq_hint" }, "px")
            )
          )
        ),

        h(Section, { title: "唤醒与事件", desc: "私聊消息会先积攒再统一处理；群里 @ 或命中触发词后进入醒着窗口，窗口内持续接收消息。", },
          h(Row, { label: "群聊醒着窗口", hint: "@/触发词后保持醒着的时长，单位毫秒", error: field_hint("wake.groupAwakeMs") },
            h(Input, { type: "number", value: draft.wake.groupAwakeMs, bad: bad("wake.groupAwakeMs"), ariaLabel: "群聊醒着窗口毫秒", onChange: value => patch("wake", "groupAwakeMs", value) })
          ),
          h(Row, { label: "群聊打包节拍", hint: "醒着窗口内多久汇总处理一批，单位毫秒", error: field_hint("wake.groupTriggerMs") },
            h(Input, { type: "number", value: draft.wake.groupTriggerMs, bad: bad("wake.groupTriggerMs"), ariaLabel: "群聊打包节拍毫秒", onChange: value => patch("wake", "groupTriggerMs", value) })
          ),
          h(Row, { label: "私聊积攒时间", hint: "连续私聊消息合并前等待的间隔，单位毫秒", error: field_hint("wake.privateGapMs") },
            h(Input, { type: "number", value: draft.wake.privateGapMs, bad: bad("wake.privateGapMs"), ariaLabel: "私聊积攒时间毫秒", onChange: value => patch("wake", "privateGapMs", value) })
          ),
          h(Row, { label: "输入状态顺延", hint: "对方正在输入/讲话时积攒计时往后推；超过这个时长没有新状态就当作停止输入并重新计时，单位毫秒", error: field_hint("wake.inputStatusTtlMs") },
            h(Input, { type: "number", value: draft.wake.inputStatusTtlMs, bad: bad("wake.inputStatusTtlMs"), ariaLabel: "输入状态顺延毫秒", onChange: value => patch("wake", "inputStatusTtlMs", value) })
          ),
          h(Row, { label: "表情提示阈值", hint: "同一会话连续多少条未发图后提示模型考虑发图；0 关闭", error: field_hint("wake.stickerHintAfter") },
            h(Input, { type: "number", value: draft.wake.stickerHintAfter, bad: bad("wake.stickerHintAfter"), ariaLabel: "表情提示阈值", onChange: value => patch("wake", "stickerHintAfter", value) })
          ),
          h(Row, { label: "事件冷却时间", hint: "同一会话两次唤醒的最短间隔，单位毫秒", error: field_hint("wake.cooldownMs") },
            h(Input, { type: "number", value: draft.wake.cooldownMs, bad: bad("wake.cooldownMs"), ariaLabel: "事件冷却时间毫秒", onChange: value => patch("wake", "cooldownMs", value) })
          ),
          h(Row, { label: "日志去重时间", hint: "重复事件在该时长内只记一次，单位毫秒", error: field_hint("wake.logDedupeMs") },
            h(Input, { type: "number", value: draft.wake.logDedupeMs, bad: bad("wake.logDedupeMs"), ariaLabel: "日志去重时间毫秒", onChange: value => patch("wake", "logDedupeMs", value) })
          ),
          h(Row, { label: "唤醒事件", hint: "英文逗号分隔，例如 message/private, message/group", error: field_hint("wake.on"), top: true },
            h(Textarea, { value: draft.wake.on, placeholder: "message/private, message/group", ariaLabel: "唤醒事件", onChange: value => patch("wake", "on", value) })
          ),
          h(Row, { label: "记录事件", hint: "写入日志的事件键，英文逗号分隔", error: field_hint("wake.log"), top: true },
            h(Textarea, { value: draft.wake.log, placeholder: "例如 message/private, message/group", ariaLabel: "记录事件", onChange: value => patch("wake", "log", value) })
          )
        ),

        h(Section, { title: "随机唤醒", desc: "按概率窗口随机找会话发起对话；这里的时间单位是分钟。", },
          h(Row, { label: "随机唤醒开关", error: field_hint("randomWake.enabled") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.randomWake.enabled, label: "随机唤醒开关", onChange: value => patch("randomWake", "enabled", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.randomWake.enabled ? "已启用" : "已关闭")
            )
          ),
          h(Row, { label: "私聊随机唤醒", error: field_hint("randomWake.private") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.randomWake.private, disabled: !draft.randomWake.enabled, label: "私聊随机唤醒", onChange: value => patch("randomWake", "private", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.randomWake.private ? "允许" : "不允许")
            )
          ),
          h(Row, { label: "群聊随机唤醒", error: field_hint("randomWake.group") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.randomWake.group, disabled: !draft.randomWake.enabled, label: "群聊随机唤醒", onChange: value => patch("randomWake", "group", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.randomWake.group ? "允许" : "不允许")
            )
          ),
          h(Row, { label: "平均间隔", hint: "分钟，1–10080，需在最短与最长之间", error: field_hint("randomWake.meanMinutes") },
            h(Input, { type: "number", value: draft.randomWake.meanMinutes, disabled: !draft.randomWake.enabled, bad: bad("randomWake.meanMinutes"), ariaLabel: "随机唤醒平均间隔分钟", onChange: value => patch("randomWake", "meanMinutes", value) })
          ),
          h(Row, { label: "最短间隔", hint: "分钟，0–10080", error: field_hint("randomWake.minMinutes") },
            h(Input, { type: "number", value: draft.randomWake.minMinutes, disabled: !draft.randomWake.enabled, bad: bad("randomWake.minMinutes"), ariaLabel: "随机唤醒最短间隔分钟", onChange: value => patch("randomWake", "minMinutes", value) })
          ),
          h(Row, { label: "最长间隔", hint: "分钟，1–10080", error: field_hint("randomWake.maxMinutes") },
            h(Input, { type: "number", value: draft.randomWake.maxMinutes, disabled: !draft.randomWake.enabled, bad: bad("randomWake.maxMinutes"), ariaLabel: "随机唤醒最长间隔分钟", onChange: value => patch("randomWake", "maxMinutes", value) })
          ),
          h(Row, { label: "每日上限", hint: "每个会话每天最多随机唤醒次数，0 为不主动", error: field_hint("randomWake.dailyMax") },
            h(Input, { type: "number", value: draft.randomWake.dailyMax, disabled: !draft.randomWake.enabled, bad: bad("randomWake.dailyMax"), ariaLabel: "随机唤醒每日上限", onChange: value => patch("randomWake", "dailyMax", value) })
          ),
          h(Row, { label: "检查间隔", hint: "秒，5–3600", error: field_hint("randomWake.tickSeconds") },
            h(Input, { type: "number", value: draft.randomWake.tickSeconds, disabled: !draft.randomWake.enabled, bad: bad("randomWake.tickSeconds"), ariaLabel: "随机唤醒检查间隔秒", onChange: value => patch("randomWake", "tickSeconds", value) })
          )
        ),

        h(Section, { title: "人设、工作区与表情", desc: "路径可以写正斜杠或反斜杠；修改后保存时会统一成正斜杠。", },
          h(Row, { label: "人设目录", hint: "personasRoot 下的子目录名；留空等同于 default", error: field_hint("persona") },
            h(Input, { value: draft.persona, mono: true, bad: bad("persona"), ariaLabel: "人设目录", onChange: value => patch_top("persona", value) })
          ),
          h(Row, { label: "工作区根目录", error: field_hint("workspaceRoot") },
            h(Input, { value: draft.workspaceRoot, mono: true, bad: bad("workspaceRoot"), ariaLabel: "工作区根目录", onChange: value => patch_top("workspaceRoot", value) })
          ),
          h(Row, { label: "人设根目录", error: field_hint("personasRoot") },
            h(Input, { value: draft.personasRoot, mono: true, bad: bad("personasRoot"), ariaLabel: "人设根目录", onChange: value => patch_top("personasRoot", value) })
          ),
          h(Row, { label: "表情目录", error: field_hint("stickers.dir") },
            h(Input, { value: draft.stickers.dir, mono: true, bad: bad("stickers.dir"), ariaLabel: "表情目录", onChange: value => patch("stickers", "dir", value) })
          ),
          h(Row, { label: "向量脚本路径", hint: "stickerEmbed.script；留空则不启用向量检索。修改后需要重启 DSH。", error: field_hint("stickerEmbed.script") },
            h(Input, { value: draft.stickerEmbed.script, mono: true, bad: bad("stickerEmbed.script"), ariaLabel: "向量脚本路径", onChange: value => patch("stickerEmbed", "script", value) })
          ),
          h(Row, { label: "向量脚本 Node 路径", hint: "stickerEmbed.node；留空使用默认的 node。修改后需要重启 DSH。", error: field_hint("stickerEmbed.node") },
            h(Input, { value: draft.stickerEmbed.node, mono: true, bad: bad("stickerEmbed.node"), ariaLabel: "向量脚本 Node 路径", onChange: value => patch("stickerEmbed", "node", value) })
          )
        ),

        h(Section, { title: "表情描述", desc: "用于批量生成表情描述；开启后 dsh-qq 会用此工作目录启动描述脚本。修改后需要重启 DSH。", },
          h(Row, { label: "表情描述开关", error: field_hint("caption.enabled") },
            h("div", { className: "dsh_qq_inline" },
              h(Switch, { checked: draft.caption.enabled, label: "表情描述开关", onChange: value => patch("caption", "enabled", value) }),
              h("span", { className: "dsh_qq_inline_text" }, draft.caption.enabled ? "已启用" : "已关闭")
            )
          ),
          h(Row, { label: "描述工作目录", hint: "caption.cwd；留空则使用“工作区根目录/caption”", error: field_hint("caption.cwd") },
            h(Input, { value: draft.caption.cwd, mono: true, placeholder: "留空使用默认目录", bad: bad("caption.cwd"), ariaLabel: "表情描述工作目录", onChange: value => patch("caption", "cwd", value) })
          ),
          h(Row, { label: "每批描述数量", hint: "1–1000", error: field_hint("caption.batch") },
            h(Input, { type: "number", value: draft.caption.batch, bad: bad("caption.batch"), ariaLabel: "每批表情描述数量", onChange: value => patch("caption", "batch", value) })
          ),
          h(Row, { label: "每批间隔", hint: "毫秒，0–600000", error: field_hint("caption.gapMs") },
            h(Input, { type: "number", value: draft.caption.gapMs, bad: bad("caption.gapMs"), ariaLabel: "表情描述每批间隔毫秒", onChange: value => patch("caption", "gapMs", value) })
          )
        ),

        h("div", { className: "dsh_qq_footer" },
          h("div", { className: "dsh_qq_footer_info" },
            dirty ? "有未保存的修改" : "没有未保存的修改",
            data.meta.updated_at ? ` · 文件更新时间 ${data.meta.updated_at}` : ""
          ),
          h("div", { className: "dsh_qq_actions" },
            h("button", { type: "button", className: "dsh_qq_btn", disabled: saving, onClick: () => { if (!dirty || window.confirm("放弃未保存的修改并重新读取 config.json？")) load(); } }, "重新读取"),
            h("button", { type: "button", className: "dsh_qq_btn dsh_qq_btn_primary", disabled: !dirty || saving, onClick: request_save }, saving ? "保存中…" : "保存")
          )
        ),

        confirm_groups ? h("div", { className: "dsh_qq_overlay", role: "dialog", "aria-modal": "true", "aria-label": "确认新增群白名单" },
          h("div", { className: "dsh_qq_dialog" },
            h("h3", { className: "dsh_qq_dialog_title" }, "确认新增群白名单"),
            h("p", { className: "dsh_qq_dialog_body" }, `新增的群：${confirm_groups.join("、")}。保存后这些群里的消息可以触发机器人；请确认群号无误。`),
            h("div", { className: "dsh_qq_dialog_actions" },
              h("button", { type: "button", className: "dsh_qq_btn", disabled: saving, onClick: () => set_confirm_groups(null) }, "取消"),
              h("button", { type: "button", className: "dsh_qq_btn dsh_qq_btn_primary", disabled: saving, onClick: () => { set_confirm_groups(null); save_now(); } }, saving ? "保存中…" : "仍然保存")
            )
          )
        ) : null
      );
    }

    const module = { exports: {} };
    const inject = ["slots"];
    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "dsh-qq",
        order: 110,
        label: () => "QQ 配置",
        inject: () => ({}),
      }, QqConfigSection)), "dsh-qq: settings section");
    }
    module.exports = { inject, apply, default: { inject, apply } };
    return module.exports;
  },
});
