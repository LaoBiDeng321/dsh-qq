window.__ModuleLoader__.load({
  id: "dsh-qq",
  factory: (require) => {
    const React = require("react");
    const { Toast, IconWarningOutlineRegular } = require("@deepseek-ai/dsh-client-ui-primitives/client");
    const h = React.createElement;
    const { useState, useEffect, useRef, Fragment } = React;
    const API = "/dsh-qq/api/config";
    const RUNTIME_API = "/dsh-qq/api/runtime";

    const CSS = `
.dsh_qq_root{
  --dsh_qq_color_text:var(--dsw-alias-label-primary);
  --dsh_qq_color_text_secondary:var(--dsw-alias-label-secondary);
  --dsh_qq_color_text_tertiary:var(--dsw-alias-label-tertiary);
  --dsh_qq_color_surface:var(--dsw-alias-bg-layer-1);
  --dsh_qq_color_hover:var(--dsw-alias-interactive-bg-hover);
  --dsh_qq_color_active:var(--dsw-alias-interactive-bg-active);
  --dsh_qq_color_border:var(--dsw-alias-border-l2);
  --dsh_qq_color_border_outline:var(--dsw-alias-border-l3);
  --dsh_qq_color_border_control:var(--dsw-alias-border-l4);
  --dsh_qq_color_focus:var(--dsw-alias-state-business-primary);
  --dsh_qq_color_error:var(--dsw-alias-state-error-primary);
  --dsh_qq_color_switch_off:var(--dsw-alias-border-l3);
  --dsh_qq_color_switch_thumb:var(--dsw-alias-switch-thumb);
  --dsh_qq_color_primary_fill:var(--dsw-alias-button-primary-fill);
  --dsh_qq_color_primary_fill_hover:var(--dsw-alias-button-primary-hover);
  --dsh_qq_color_on_primary:var(--dsw-alias-label-primary-foreground);
  --dsh_qq_color_panel_fill:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2));
  --dsh_qq_color_panel_stroke:var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4));
  --dsh_qq_color_mask:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.24));
  --dsh_qq_color_select_option:var(--dsw-alias-bg-layer-2);
  --dsh_qq_radius_inline:var(--dsw-radius-sm,8px);
  --dsh_qq_radius_control:var(--dsw-radius-md,12px);
  --dsh_qq_radius_dialog:var(--dsw-radius-lg,16px);
  --dsh_qq_radius_panel:var(--dsw-radius-xl,20px);
  --dsh_qq_space_1:8px;
  --dsh_qq_space_2:16px;
  --dsh_qq_space_3:24px;
  --dsh_qq_space_4:32px;
  --dsh_qq_font_size_xs:12px;
  --dsh_qq_font_size_sm:13px;
  --dsh_qq_font_size_md:14px;
  --dsh_qq_font_size_title:18px;
  --dsh_qq_line_height_xs:18px;
  --dsh_qq_line_height_sm:20px;
  --dsh_qq_line_height_md:22px;
  --dsh_qq_line_height_title:28px;
  --dsh_qq_control_height:32px;
  --dsh_qq_control_height_compact:24px;
  --dsh_qq_focus_ring:2px solid var(--dsh_qq_color_focus);
  --dsh_qq_transition:.12s ease;
  box-sizing:border-box;width:100%;max-width:820px;margin:0 auto;padding:var(--dsh_qq_space_1) 0 var(--dsh_qq_space_4);color:var(--dsh_qq_color_text);font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm)
}
.dsh_qq_root *{box-sizing:border-box}
.dsh_qq_hero{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:var(--dsh_qq_space_2);margin:0;padding:var(--dsh_qq_space_1) 0 var(--dsh_qq_space_3)}
.dsh_qq_hero_copy{min-width:0;display:flex;flex-direction:column;gap:var(--dsh_qq_space_1);flex:1 1 320px}
.dsh_qq_hero_heading{display:flex;align-items:center;flex-wrap:wrap;gap:var(--dsh_qq_space_1)}
.dsh_qq_hero_title{margin:0;font-size:var(--dsh_qq_font_size_title);font-weight:500;line-height:var(--dsh_qq_line_height_title);color:var(--dsh_qq_color_text)}
.dsh_qq_hero_version{display:inline-flex;align-items:center;height:var(--dsh_qq_control_height_compact);padding:0 var(--dsh_qq_space_1);border-radius:var(--dsh_qq_radius_inline);background:var(--dsh_qq_color_hover);color:var(--dsh_qq_color_text_secondary);font-size:var(--dsh_qq_font_size_xs);font-weight:400;line-height:var(--dsh_qq_line_height_xs);white-space:nowrap}
.dsh_qq_hero_desc{margin:0;font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm);color:var(--dsh_qq_color_text_secondary)}
.dsh_qq_github{display:inline-flex;align-items:center;justify-content:center;gap:var(--dsh_qq_space_1);flex:none;height:var(--dsh_qq_control_height);padding:0 var(--dsh_qq_space_2);border:0.5px solid var(--dsh_qq_color_border_outline);border-radius:var(--dsh_qq_radius_control);background:transparent;color:var(--dsh_qq_color_text);font-size:var(--dsh_qq_font_size_sm);font-weight:500;line-height:var(--dsh_qq_line_height_sm);text-decoration:none;transition:background var(--dsh_qq_transition)}
.dsh_qq_github .dsh_qq_icon{width:16px;height:16px}
.dsh_qq_star_hint{white-space:nowrap}
.dsh_qq_github:hover{background:var(--dsh_qq_color_hover)}
.dsh_qq_github:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:2px}
.dsh_qq_section{display:flex;flex-direction:column;gap:var(--dsh_qq_space_1);min-width:0}
.dsh_qq_section + .dsh_qq_section{margin-top:var(--dsh_qq_space_3)}
.dsh_qq_section_head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--dsh_qq_space_1) var(--dsh_qq_space_2);min-height:var(--dsh_qq_control_height_compact)}
.dsh_qq_section_title{margin:0;font-size:var(--dsh_qq_font_size_md);font-weight:600;line-height:var(--dsh_qq_line_height_md);color:var(--dsh_qq_color_text)}
.dsh_qq_section_meta{font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);text-align:right}
.dsh_qq_panel{display:flex;flex-direction:column;min-width:0;padding:0 var(--dsh_qq_space_2);border:0.5px solid var(--dsh_qq_color_panel_stroke);border-radius:var(--dsh_qq_radius_panel);background:var(--dsh_qq_color_panel_fill)}
.dsh_qq_group{display:flex;flex-direction:column;gap:var(--dsh_qq_space_2);min-width:0;padding:var(--dsh_qq_space_2) 0;border-top:0.5px solid var(--dsh_qq_color_border)}
.dsh_qq_group:first-child{border-top:0}
.dsh_qq_group_head{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:var(--dsh_qq_space_1) var(--dsh_qq_space_2)}
.dsh_qq_group_title{margin:0;font-size:var(--dsh_qq_font_size_sm);font-weight:600;line-height:var(--dsh_qq_line_height_sm);color:var(--dsh_qq_color_text)}
.dsh_qq_group_meta{font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);text-align:right}
.dsh_qq_advanced{display:flex;flex-direction:column;min-width:0}
.dsh_qq_disclosure{display:inline-flex;align-items:center;gap:var(--dsh_qq_space_1);height:var(--dsh_qq_control_height_compact);padding:0;border:0;border-radius:var(--dsh_qq_radius_inline);background:transparent;color:var(--dsh_qq_color_text_secondary);font-family:inherit;font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);cursor:pointer;transition:color var(--dsh_qq_transition)}
.dsh_qq_disclosure:hover{color:var(--dsh_qq_color_text)}
.dsh_qq_disclosure:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:2px}
.dsh_qq_disclosure .dsh_qq_icon{width:12px;height:12px;transition:transform var(--dsh_qq_transition)}
.dsh_qq_disclosure[aria-expanded="true"] .dsh_qq_icon{transform:rotate(180deg)}
.dsh_qq_row{display:grid;grid-template-columns:minmax(128px,168px) minmax(0,1fr);gap:var(--dsh_qq_space_3);align-items:center;min-width:0}
.dsh_qq_row_top{align-items:start}
.dsh_qq_row_label{display:flex;align-items:center;flex-wrap:wrap;gap:var(--dsh_qq_space_1);min-width:0;min-height:var(--dsh_qq_control_height)}
.dsh_qq_label{font-size:var(--dsh_qq_font_size_sm);font-weight:500;line-height:var(--dsh_qq_line_height_sm);color:var(--dsh_qq_color_text)}
.dsh_qq_tag{font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);white-space:nowrap}
.dsh_qq_control{min-width:0;display:flex;flex-direction:column;gap:var(--dsh_qq_space_1)}
.dsh_qq_control_end{align-items:flex-end}
.dsh_qq_control_end .dsh_qq_error{text-align:right}
.dsh_qq_input,.dsh_qq_whitelist_select{width:100%;height:var(--dsh_qq_control_height);border:0.5px solid var(--dsh_qq_color_border_control);border-radius:var(--dsh_qq_radius_control);background:var(--dsh_qq_color_surface);color:var(--dsh_qq_color_text);font-family:inherit;font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm);outline:none;padding:0 var(--dsh_qq_space_1);transition:border-color var(--dsh_qq_transition)}
.dsh_qq_input::placeholder{color:var(--dsh_qq_color_text_tertiary)}
.dsh_qq_input:focus,.dsh_qq_whitelist_select:focus{border-color:var(--dsh_qq_color_focus)}
.dsh_qq_input:disabled{opacity:.5;cursor:not-allowed}
.dsh_qq_input_bad,.dsh_qq_input_bad:focus{border-color:var(--dsh_qq_color_error)}
.dsh_qq_input_bare{flex:1;width:auto;min-width:0;height:100%;border:0;border-radius:0;background:transparent;padding:0 0 0 var(--dsh_qq_space_1)}
.dsh_qq_select{color-scheme:light;cursor:pointer}
.dsh_qq_select option{background-color:var(--dsh_qq_color_select_option);color:var(--dsh_qq_color_text)}
:is(body,html)[data-ds-dark-theme] .dsh_qq_select{color-scheme:dark}
.dsh_qq_select:disabled{color:var(--dsh_qq_color_text_secondary);cursor:default;opacity:.5}
.dsh_qq_whitelist_select{flex:none;width:96px;padding:0 var(--dsh_qq_space_1)}
.dsh_qq_field{display:flex;align-items:center;width:100%;height:var(--dsh_qq_control_height);min-width:0;border:0.5px solid var(--dsh_qq_color_border_control);border-radius:var(--dsh_qq_radius_control);background:var(--dsh_qq_color_surface);transition:border-color var(--dsh_qq_transition)}
.dsh_qq_field:focus-within{border-color:var(--dsh_qq_color_focus)}
.dsh_qq_field_bad,.dsh_qq_field_bad:focus-within{border-color:var(--dsh_qq_color_error)}
.dsh_qq_action_row{display:flex;align-items:center;gap:8px;min-width:0}
.dsh_qq_action_row .dsh_qq_input{flex:1;width:auto;min-width:0}
.dsh_qq_action_row .dsh_qq_btn{flex:none}
.dsh_qq_runtime{display:flex;flex-direction:column;gap:8px;min-width:0}
.dsh_qq_runtime_head{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.dsh_qq_runtime_status{display:inline-flex;align-items:center;height:24px;padding:0 8px;border:0.5px solid var(--dsh_qq_color_border_outline);border-radius:var(--dsh_qq_radius_inline);color:var(--dsh_qq_color_text_secondary);font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);white-space:nowrap}
.dsh_qq_runtime_status[data-state="online"]{border-color:transparent;background:var(--dsh_qq_color_primary_fill);color:var(--dsh_qq_color_on_primary)}
.dsh_qq_runtime_hint{min-width:0;font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);word-break:break-word}
.dsh_qq_runtime_actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.dsh_qq_runtime_qr{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-width:0}
.dsh_qq_runtime_qr img{display:block;width:176px;height:176px;border:0.5px solid var(--dsh_qq_color_border);border-radius:var(--dsh_qq_radius_control);background:var(--dsh_qq_color_surface)}
.dsh_qq_runtime_logs{margin:0;padding:8px;max-height:200px;overflow:auto;border:0.5px solid var(--dsh_qq_color_border);border-radius:var(--dsh_qq_radius_inline);background:var(--dsh_qq_color_surface);color:var(--dsh_qq_color_text_secondary);font-family:var(--dsw-font-mono,monospace);font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);white-space:pre-wrap;word-break:break-word}
.dsh_qq_runtime_manual_open{display:flex;min-width:0}
.dsh_qq_runtime_manual{display:flex;flex-direction:column;gap:16px;min-width:0;padding-top:8px}
.dsh_qq_mono{font-family:var(--dsw-font-mono,monospace)}
.dsh_qq_unit{flex:none;padding:0 var(--dsh_qq_space_1) 0 0;font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);white-space:nowrap}
.dsh_qq_error{font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_error)}
.dsh_qq_switch{position:relative;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsh_qq_color_switch_off);cursor:pointer;flex:none;transition:background var(--dsh_qq_transition)}
.dsh_qq_switch[aria-checked="true"]{background:var(--dsh_qq_color_primary_fill)}
.dsh_qq_switch:disabled{opacity:.5;cursor:not-allowed}
.dsh_qq_switch:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:2px}
.dsh_qq_switch_thumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsh_qq_color_switch_thumb);transition:transform var(--dsh_qq_transition)}
.dsh_qq_switch[aria-checked="true"] .dsh_qq_switch_thumb{background:var(--dsh_qq_color_on_primary);transform:translateX(16px)}
.dsh_qq_theme_row{display:flex;justify-content:flex-end;gap:var(--dsh_qq_space_1);width:100%;min-width:0}
.dsh_qq_segments{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:var(--dsh_qq_space_1);width:100%;min-width:0}
.dsh_qq_theme_opt,.dsh_qq_segment{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:var(--dsh_qq_space_1);height:var(--dsh_qq_control_height);padding:0 var(--dsh_qq_space_2);border:0.5px solid var(--dsh_qq_color_border_outline);border-radius:var(--dsh_qq_radius_control);background:transparent;color:var(--dsh_qq_color_text);font-family:inherit;font-size:var(--dsh_qq_font_size_sm);font-weight:500;line-height:var(--dsh_qq_line_height_sm);cursor:pointer;white-space:nowrap;transition:background var(--dsh_qq_transition),color var(--dsh_qq_transition)}
.dsh_qq_theme_opt{min-width:88px}
.dsh_qq_theme_opt:hover,.dsh_qq_segment:hover{background:var(--dsh_qq_color_hover)}
.dsh_qq_theme_opt[aria-checked="true"],.dsh_qq_segment[aria-checked="true"]{border-color:transparent;background:var(--dsh_qq_color_primary_fill);color:var(--dsh_qq_color_on_primary)}
.dsh_qq_theme_opt[aria-checked="true"]:hover,.dsh_qq_segment[aria-checked="true"]:hover{background:var(--dsh_qq_color_primary_fill_hover)}
.dsh_qq_theme_opt:focus-visible,.dsh_qq_segment:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:2px}
.dsh_qq_icon{width:16px;height:16px;flex:none;display:block}
.dsh_qq_banner{margin:0 0 var(--dsh_qq_space_2);padding:var(--dsh_qq_space_1) var(--dsh_qq_space_2);border:0.5px solid var(--dsh_qq_color_border);border-radius:var(--dsh_qq_radius_control);color:var(--dsh_qq_color_text_secondary);font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm);white-space:pre-wrap}
.dsh_qq_banner_error{border-color:var(--dsh_qq_color_error);color:var(--dsh_qq_color_error)}
.dsh_qq_list{display:flex;flex-direction:column;gap:var(--dsh_qq_space_1);min-width:0}
.dsh_qq_cards{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:var(--dsh_qq_space_1)}
.dsh_qq_card{display:inline-flex;align-items:center;min-width:0;max-width:100%;height:var(--dsh_qq_control_height_compact);padding:0 0 0 var(--dsh_qq_space_1);border:0.5px solid var(--dsh_qq_color_border_outline);border-radius:var(--dsh_qq_radius_inline);background:var(--dsh_qq_color_surface)}
.dsh_qq_card_text{min-width:0;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text)}
.dsh_qq_card_remove{flex:none;align-self:stretch;width:var(--dsh_qq_control_height_compact);display:flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:0 var(--dsh_qq_radius_inline) var(--dsh_qq_radius_inline) 0;background:transparent;color:var(--dsh_qq_color_text_secondary);cursor:pointer;transition:color var(--dsh_qq_transition),background var(--dsh_qq_transition)}
.dsh_qq_card_remove .dsh_qq_icon{width:12px;height:12px}
.dsh_qq_card_remove:hover{color:var(--dsh_qq_color_text);background:var(--dsh_qq_color_hover)}
.dsh_qq_card_remove:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:-2px}
.dsh_qq_whitelist{display:flex;flex-direction:column;gap:var(--dsh_qq_space_1);min-width:0}
.dsh_qq_whitelist_item{display:flex;flex-direction:column;gap:var(--dsh_qq_space_1);min-width:0}
.dsh_qq_whitelist_row{display:flex;align-items:center;gap:var(--dsh_qq_space_1);min-height:var(--dsh_qq_control_height);min-width:0}
.dsh_qq_whitelist_qq{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm);color:var(--dsh_qq_color_text)}
.dsh_qq_whitelist_remove{flex:none;width:var(--dsh_qq_control_height);height:var(--dsh_qq_control_height);display:flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:var(--dsh_qq_radius_inline);background:transparent;color:var(--dsh_qq_color_text_secondary);cursor:pointer;transition:color var(--dsh_qq_transition),background var(--dsh_qq_transition)}
.dsh_qq_whitelist_remove:hover{color:var(--dsh_qq_color_text);background:var(--dsh_qq_color_hover)}
.dsh_qq_whitelist_remove:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:-2px}
.dsh_qq_footer{display:flex;align-items:center;justify-content:flex-end;gap:var(--dsh_qq_space_2);padding:var(--dsh_qq_space_2) 0;border-top:0.5px solid var(--dsh_qq_color_border)}
.dsh_qq_footer_info{margin-right:auto;font-size:var(--dsh_qq_font_size_xs);line-height:var(--dsh_qq_line_height_xs);color:var(--dsh_qq_color_text_secondary);min-width:0}
.dsh_qq_scroll{min-width:0}
[data-shortcut-modal="settings"] .dsh_qq_root.dsh_qq_pinned{height:100%;max-height:100%;margin:0 auto;padding:0;display:flex;flex-direction:column;overflow:hidden}
[data-shortcut-modal="settings"] :has(> .dsh_qq_root.dsh_qq_pinned){padding-bottom:0 !important;overflow:hidden !important}
[data-shortcut-modal="settings"] .dsh_qq_root.dsh_qq_pinned .dsh_qq_scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:var(--dsh_qq_space_1) 0 var(--dsh_qq_space_3)}
[data-shortcut-modal="settings"] .dsh_qq_root.dsh_qq_pinned .dsh_qq_footer{flex:none;margin-top:0}
.dsh_qq_actions{display:flex;align-items:center;justify-content:flex-end;gap:var(--dsh_qq_space_1);flex:none}
.dsh_qq_actions_wide{width:100%}
.dsh_qq_btn{height:var(--dsh_qq_control_height);padding:0 var(--dsh_qq_space_2);border:0.5px solid var(--dsh_qq_color_border_outline);border-radius:var(--dsh_qq_radius_control);background:transparent;color:var(--dsh_qq_color_text);font-family:inherit;font-size:var(--dsh_qq_font_size_sm);font-weight:500;line-height:var(--dsh_qq_line_height_sm);cursor:pointer;white-space:nowrap;transition:background var(--dsh_qq_transition)}
.dsh_qq_btn:hover:not(:disabled){background:var(--dsh_qq_color_hover)}
.dsh_qq_btn:active:not(:disabled){background:var(--dsh_qq_color_active)}
.dsh_qq_btn:disabled{opacity:.4;cursor:not-allowed}
.dsh_qq_btn_primary{border-color:transparent;background:var(--dsh_qq_color_primary_fill);color:var(--dsh_qq_color_on_primary)}
.dsh_qq_btn_primary:hover:not(:disabled){background:var(--dsh_qq_color_primary_fill_hover)}
.dsh_qq_btn:focus-visible{outline:var(--dsh_qq_focus_ring);outline-offset:2px}
.dsh_qq_overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:var(--dsh_qq_space_2);background:var(--dsh_qq_color_mask);backdrop-filter:var(--dsw-mask-blur,none)}
.dsh_qq_dialog{width:100%;max-width:440px;display:flex;flex-direction:column;gap:var(--dsh_qq_space_2);padding:var(--dsh_qq_space_3);border:0.5px solid var(--dsh_qq_color_panel_stroke);border-radius:var(--dsh_qq_radius_dialog);background:var(--dsh_qq_color_panel_fill);box-shadow:var(--dsw-elevation-prominent,var(--dsw-shadow-lv3));color:var(--dsh_qq_color_text)}
.dsh_qq_dialog_title{margin:0;font-size:var(--dsh_qq_font_size_md);font-weight:600;line-height:var(--dsh_qq_line_height_md)}
.dsh_qq_dialog_body{margin:0;font-size:var(--dsh_qq_font_size_sm);line-height:var(--dsh_qq_line_height_sm);color:var(--dsh_qq_color_text_secondary);word-break:break-word}
.dsh_qq_dialog_actions{display:flex;justify-content:flex-end;gap:var(--dsh_qq_space_1)}
.dsh_qq_loading{display:flex;flex-direction:column;gap:var(--dsh_qq_space_3);padding:var(--dsh_qq_space_2) 0}
.dsh_qq_skeleton{height:var(--dsh_qq_control_height);border-radius:var(--dsh_qq_radius_control);background:var(--dsh_qq_color_border);opacity:.45}
@media(max-width:640px){.dsh_qq_row{grid-template-columns:minmax(0,1fr);gap:var(--dsh_qq_space_1)}.dsh_qq_row_label{min-height:0}.dsh_qq_footer{flex-wrap:wrap}.dsh_qq_actions{width:100%;justify-content:flex-end}.dsh_qq_footer_info{width:100%;margin-right:0}.dsh_qq_section_meta{text-align:left}.dsh_qq_theme_row,.dsh_qq_segments{justify-content:flex-start;flex-wrap:wrap}}
@media(prefers-reduced-motion:reduce){.dsh_qq_root *{transition:none !important}}
`;

    function to_draft(values) {
      const v = values;
      return {
        onebot: { url: v.onebot.url, botUin: v.onebot.botUin },
        access: {
          master: (v.access.owners || [])[0] || "",
          whitelist: [
            ...[...(v.access.owners || [])].slice(1).map(qq => ({ qq: String(qq), role: "admin" })),
            ...(v.access.guests || []).map(qq => ({ qq: String(qq), role: "guest" })),
          ],
          groups: [...(v.access.groups || [])],
          triggerNames: [...(v.access.triggerNames || [])],
        },
        quietHours: { ...v.quietHours },
        reply: { ...v.reply },
        render: { ...v.render },
        wake: {
          ...v.wake,
          sleep: { ...(v.wake.sleep || {}) },
          on: [...(v.wake.on || [])],
          log: [...(v.wake.log || [])],
        },
        randomWake: { ...v.randomWake },
        handover: { ...v.handover },
        promptInjection: { ...v.promptInjection },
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
        className: "dsh_qq_icon",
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
      if (name === "system") {
        return h("svg", common,
          h("rect", { x: 1.8, y: 2.5, width: 12.4, height: 8.5, rx: 1.2 }),
          h("path", { d: "M5.5 13.5h5M8 11v2.5" })
        );
      }
      if (name === "dark") {
        return h("svg", common, h("path", { d: "M13.6 9.8A5.6 5.6 0 0 1 6.2 2.4a5.6 5.6 0 1 0 7.4 7.4Z" }));
      }
      return h("svg", common,
        h("circle", { cx: 8, cy: 8, r: 2.9 }),
        h("path", { d: "M8 1.2v1.5M8 13.3v1.5M1.2 8h1.5M13.3 8h1.5M3.2 3.2l1.1 1.1M11.7 11.7l1.1 1.1M12.8 3.2l-1.1 1.1M4.3 11.7l-1.1 1.1" })
      );
    }

    function CloseIcon() {
      return h("svg", {
        className: "dsh_qq_icon",
        viewBox: "0 0 16 16",
        width: 16,
        height: 16,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        "aria-hidden": true,
      }, h("path", { d: "M4 4l8 8M12 4l-8 8" }));
    }

    function GithubIcon() {
      return h("svg", {
        className: "dsh_qq_icon",
        viewBox: "0 0 16 16",
        width: 16,
        height: 16,
        fill: "currentColor",
        "aria-hidden": true,
      }, h("path", { d: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" }));
    }

    function ChevronIcon() {
      return h("svg", {
        className: "dsh_qq_icon",
        viewBox: "0 0 16 16",
        width: 16,
        height: 16,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
      }, h("path", { d: "M4 6l4 4 4-6" }));
    }

    const RENDER_THEMES = [
      { value: "light", label: "浅色" },
      { value: "dark", label: "深色" },
      { value: "system", label: "跟随系统" },
    ];

    const RUNTIME_STATE_LABELS = {
      loading: "读取中",
      unsupported: "不支持",
      missing_node: "缺少 Node",
      missing_pnpm: "缺少 pnpm",
      not_installed: "尚未下载",
      stopped: "未运行",
      installing: "正在下载",
      starting: "正在启动",
      waiting_scan: "等待扫码",
      online: "已连接",
      restarting: "等待重连",
      stopping: "正在停止",
      error: "状态异常",
    };

    function runtime_label(state) {
      return RUNTIME_STATE_LABELS[state] || "读取中";
    }

    function runtime_hint(runtime, uin) {
      if (!runtime) return "正在读取内置运行时状态";
      const state = runtime.state || "loading";
      if (state === "unsupported") return "内置运行时目前只支持 Windows 和 Linux";
      if (state === "missing_node") return "未找到满足要求的 Node";
      if (state === "missing_pnpm") return "未找到随 DSH 提供的 pnpm";
      if (state === "not_installed") return "首次启动会自动下载 Napuketto，无需手动安装";
      if (state === "stopped") return runtime.uin ? `机器人 ${runtime.uin} 未运行` : "输入机器人 QQ 号后点击启动";
      if (state === "installing") return "正在下载并安装 Napuketto，请稍候";
      if (state === "starting") return "正在启动 QQ 账号进程";
      if (state === "waiting_scan") return "使用手机 QQ 扫描二维码登录";
      if (state === "online") return `机器人 ${runtime.uin || uin || "QQ"} 已连接`;
      if (state === "restarting") return "账号进程正在重启";
      if (state === "stopping") return "正在停止后台进程";
      return runtime.error || "内置运行时状态异常";
    }

    function ms_to_s(value) {
      if (value === "" || value === null || value === undefined) return "";
      const number = Number(value);
      return Number.isFinite(number) ? number / 1000 : "";
    }

    function s_to_ms(value) {
      if (value === "" || value === null || value === undefined || String(value).trim() === "") return "";
      const number = Number(value);
      return Number.isFinite(number) ? Math.round(number * 1000) : "";
    }

    function owners_payload(access) {
      const master = String(access.master || "").trim();
      const whitelist = (access.whitelist || [])
        .filter(item => item && item.role === "admin")
        .map(item => String(item.qq || "").trim())
        .filter(item => item !== "" && item !== master);
      return master === "" ? whitelist : [master, ...whitelist];
    }

    function guests_payload(access) {
      const seen = new Set();
      const guests = [];
      for (const item of access.whitelist || []) {
        if (!item || item.role !== "guest") continue;
        const qq = String(item.qq || "").trim();
        if (qq === "" || seen.has(qq)) continue;
        seen.add(qq);
        guests.push(qq);
      }
      return guests;
    }

    function Row({ label, tag, error, top, end, children }) {
      return h("div", { className: `dsh_qq_row${top ? " dsh_qq_row_top" : ""}` },
        h("div", { className: "dsh_qq_row_label" },
          h("span", { className: "dsh_qq_label" }, label),
          tag ? h("span", { className: "dsh_qq_tag" }, tag) : null
        ),
        h("div", { className: `dsh_qq_control${end ? " dsh_qq_control_end" : ""}` },
          children,
          error ? h("div", { className: "dsh_qq_error", role: "alert" }, error) : null
        )
      );
    }

    function Section({ title, action, meta, children }) {
      const has_body = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
      return h("section", { className: "dsh_qq_section" },
        h("div", { className: "dsh_qq_section_head" },
          h("h3", { className: "dsh_qq_section_title" }, title),
          action || (meta ? h("span", { className: "dsh_qq_section_meta" }, meta) : null)
        ),
        has_body ? h("div", { className: "dsh_qq_panel" }, children) : null
      );
    }

    function Subsection({ title, meta, lead, children }) {
      return h("div", { className: `dsh_qq_group${lead ? " dsh_qq_group_lead" : ""}` },
        title ? h("div", { className: "dsh_qq_group_head" },
          h("h4", { className: "dsh_qq_group_title" }, title),
          meta ? h("span", { className: "dsh_qq_group_meta" }, meta) : null
        ) : null,
        children
      );
    }

    const advanced_fields = new Set([
      "wake.groupAwakeMs",
      "wake.groupTriggerMs",
      "wake.privateGapMs",
      "wake.inputStatusTtlMs",
      "wake.logDedupeMs",
      "reply.turnTimeoutMs",
      "randomWake.tickSeconds",
      "promptInjection.time",
      "promptInjection.chatType",
      "promptInjection.identity",
    ]);

    function is_advanced_field(name) {
      return advanced_fields.has(name);
    }

    function Hero({ plugin }) {
      const repository = plugin.repository || "https://github.com/LaoBiDeng321/dsh-qq";
      return h("header", { className: "dsh_qq_hero" },
        h("div", { className: "dsh_qq_hero_copy" },
          h("div", { className: "dsh_qq_hero_heading" },
            h("h2", { className: "dsh_qq_hero_title" }, plugin.name || "dsh-qq"),
            plugin.version ? h("span", { className: "dsh_qq_hero_version" }, `v${plugin.version}`) : null
          ),
          plugin.description ? h("p", { className: "dsh_qq_hero_desc" }, plugin.description) : null
        ),
        h("a", {
          className: "dsh_qq_github",
          href: repository,
          target: "_blank",
          rel: "noopener noreferrer",
          "aria-label": "在 GitHub 打开 dsh-qq 项目",
          title: "在 GitHub 打开 dsh-qq 项目",
        },
          h(GithubIcon),
          h("span", { className: "dsh_qq_star_hint" }, "喜欢的话点个 Star 吧")
        )
      );
    }

    function Input({ value, onChange, disabled, bad, bare, type, placeholder, mono, ariaLabel, min, max, step }) {
      return h("input", {
        type: type || "text",
        className: `dsh_qq_input${bare ? " dsh_qq_input_bare" : bad ? " dsh_qq_input_bad" : ""}${mono ? " dsh_qq_mono" : ""}`,
        value: value ?? "",
        disabled: !!disabled,
        placeholder: placeholder || "",
        "aria-label": ariaLabel,
        autoComplete: "off",
        spellCheck: false,
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
        ...(step !== undefined ? { step } : {}),
        onChange: (event) => onChange(event.target.value),
      });
    }

    function NumberField({ value, onChange, disabled, bad, ariaLabel, unit, min, max, step }) {
      return h("div", { className: `dsh_qq_field${bad ? " dsh_qq_field_bad" : ""}` },
        h(Input, { type: "number", value, disabled, bare: true, ariaLabel, min, max, step, onChange }),
        unit ? h("span", { className: "dsh_qq_unit" }, unit) : null
      );
    }

    function SecondsField({ value, onChange, disabled, bad, ariaLabel, minMs, maxMs }) {
      return h(NumberField, {
        value: ms_to_s(value),
        disabled,
        bad,
        ariaLabel,
        unit: "秒",
        min: minMs / 1000,
        max: maxMs / 1000,
        step: "any",
        onChange: seconds => onChange(s_to_ms(seconds)),
      });
    }

    function ListField({ value, onChange, placeholder, ariaLabel, mono, error, exclude }) {
      const [text, set_text] = useState("");
      const input_ref = useRef(null);
      const items = Array.isArray(value) ? value : [];
      const blocked = Array.isArray(exclude) ? exclude : [];
      const trimmed = text.trim();
      const can_add = trimmed !== "" && !items.includes(trimmed) && !blocked.includes(trimmed);

      function add(event) {
        if (event) event.preventDefault();
        if (!can_add) return;
        onChange([...items, trimmed]);
        set_text("");
        if (input_ref.current) input_ref.current.focus();
      }

      function remove(index) {
        onChange(items.filter((_, i) => i !== index));
      }

      return h("div", { className: "dsh_qq_list" },
        h("form", { className: "dsh_qq_action_row", onSubmit: add },
          h("input", {
            ref: input_ref,
            type: "text",
            className: `dsh_qq_input${mono ? " dsh_qq_mono" : ""}${error ? " dsh_qq_input_bad" : ""}`,
            value: text,
            placeholder: placeholder || "",
            "aria-label": ariaLabel,
            autoComplete: "off",
            spellCheck: false,
            onChange: (event) => set_text(event.target.value),
          }),
          h("button", { type: "submit", className: "dsh_qq_btn", disabled: !can_add, "aria-label": `添加${ariaLabel}` }, "添加")
        ),
        error ? h("div", { className: "dsh_qq_error", role: "alert" }, error) : null,
        items.length > 0
          ? h("ul", { className: "dsh_qq_cards", "aria-label": `${ariaLabel}列表` },
              items.map((item, index) => h("li", { key: `${index}-${item}`, className: "dsh_qq_card" },
                h("span", { className: `dsh_qq_card_text${mono ? " dsh_qq_mono" : ""}`, title: item }, item),
                h("button", {
                  type: "button",
                  className: "dsh_qq_card_remove",
                  "aria-label": `移除 ${item}`,
                  title: "移除",
                  onClick: () => remove(index),
                }, h(CloseIcon))
              ))
            )
          : null
      );
    }

    const ADMIN_WARNING = "管理员可让当前 BOT 操作本机，请确认你信任此人。";
    const WHITELIST_ROLES = [
      { value: "guest", label: "访客" },
      { value: "admin", label: "管理员" },
    ];

    function WhitelistField({ value, onChange, master, error }) {
      const [qq_text, set_qq_text] = useState("");
      const [role, set_role] = useState("guest");
      const input_ref = useRef(null);
      const items = Array.isArray(value) ? value : [];
      const master_qq = String(master || "").trim();
      const trimmed = qq_text.trim();
      const can_add = trimmed !== "" && trimmed !== master_qq && !items.some(item => item.qq === trimmed);

      function add(event) {
        if (event) event.preventDefault();
        if (!can_add) return;
        onChange([...items, { qq: trimmed, role }]);
        set_qq_text("");
        if (input_ref.current) input_ref.current.focus();
      }

      function remove(index) {
        onChange(items.filter((_, i) => i !== index));
      }

      function change_role(index, next_role) {
        onChange(items.map((item, i) => (i === index ? { ...item, role: next_role } : item)));
      }

      const role_select = (current, ariaLabel, on_change) => h("select", {
        className: `dsh_qq_whitelist_select dsh_qq_select`,
        value: current,
        "aria-label": ariaLabel,
        onChange: (event) => on_change(event.target.value),
      }, WHITELIST_ROLES.map(option => h("option", { key: option.value, value: option.value }, option.label)));

      return h("div", { className: "dsh_qq_whitelist" },
        items.map((item, index) => h("div", { key: `${index}-${item.qq}`, className: "dsh_qq_whitelist_item" },
          h("div", { className: "dsh_qq_whitelist_row" },
            h("span", { className: "dsh_qq_whitelist_qq dsh_qq_mono", title: item.qq }, item.qq),
            role_select(item.role, `${item.qq} 的角色`, next_role => change_role(index, next_role)),
            h("button", {
              type: "button",
              className: "dsh_qq_whitelist_remove",
              "aria-label": `移除 ${item.qq}`,
              title: "移除",
              onClick: () => remove(index),
            }, h(CloseIcon))
          ),
          item.role === "admin" ? h("div", { className: "dsh_qq_error", role: "alert" }, ADMIN_WARNING) : null
        )),
        h("div", { className: "dsh_qq_whitelist_item" },
          h("form", { className: "dsh_qq_action_row", onSubmit: add },
            role_select(role, "个人白名单角色", set_role),
            h("input", {
              ref: input_ref,
              type: "text",
              className: `dsh_qq_input dsh_qq_mono${error ? " dsh_qq_input_bad" : ""}`,
              value: qq_text,
              placeholder: "输入 QQ 号",
              "aria-label": "个人白名单 QQ 号",
              autoComplete: "off",
              spellCheck: false,
              onChange: (event) => set_qq_text(event.target.value),
            }),
            h("button", { type: "submit", className: "dsh_qq_btn", disabled: !can_add, "aria-label": "添加个人白名单" }, "添加")
          ),
          role === "admin" ? h("div", { className: "dsh_qq_error", role: "alert" }, ADMIN_WARNING) : null
        ),
        error ? h("div", { className: "dsh_qq_error", role: "alert" }, error) : null
      );
    }

    function EventListField({ value, onChange, options, ariaLabel, error }) {
      const [choice, set_choice] = useState("");
      const items = Array.isArray(value) ? value : [];
      const all = Array.isArray(options) ? options : [];
      const available = all.filter(option => option && option.value && !items.includes(option.value));
      const selected = available.some(option => option.value === choice) ? choice : (available[0] ? available[0].value : "");
      const label_of = (item) => {
        const hit = all.find(option => option.value === item);
        return hit ? hit.label : item;
      };

      function add(event) {
        if (event) event.preventDefault();
        if (!selected) return;
        onChange([...items, selected]);
        set_choice("");
      }

      function remove(index) {
        onChange(items.filter((_, i) => i !== index));
      }

      return h("div", { className: "dsh_qq_list" },
        h("form", { className: "dsh_qq_action_row", onSubmit: add },
          h("select", {
            className: `dsh_qq_input dsh_qq_select${error ? " dsh_qq_input_bad" : ""}`,
            value: selected,
            disabled: available.length === 0,
            "aria-label": `选择${ariaLabel}`,
            onChange: (event) => set_choice(event.target.value),
          }, available.length === 0
            ? h("option", { value: "" }, all.length === 0 ? "暂无可用事件" : "已全部添加")
            : available.map(option => h("option", { key: option.value, value: option.value }, option.label))
          ),
          h("button", { type: "submit", className: "dsh_qq_btn", disabled: !selected, "aria-label": `添加${ariaLabel}` }, "添加")
        ),
        error ? h("div", { className: "dsh_qq_error", role: "alert" }, error) : null,
        items.length > 0
          ? h("ul", { className: "dsh_qq_cards", "aria-label": `${ariaLabel}列表` },
              items.map((item, index) => {
                const label = label_of(item);
                return h("li", { key: `${index}-${item}`, className: "dsh_qq_card" },
                  h("span", { className: "dsh_qq_card_text", title: item === label ? label : `${label}（${item}）` }, label),
                  h("button", {
                    type: "button",
                    className: "dsh_qq_card_remove",
                    "aria-label": `移除 ${label}`,
                    title: "移除",
                    onClick: () => remove(index),
                  }, h(CloseIcon))
                );
              })
            )
          : null
      );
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
      const notice_seq = useRef(0);
      const [confirm_groups, set_confirm_groups] = useState(null);
      const [advanced_open, set_advanced_open] = useState(false);
      const [runtime, set_runtime] = useState(null);
      const [runtime_busy, set_runtime_busy] = useState("");
      const [runtime_error, set_runtime_error] = useState("");
      const [runtime_poll_error, set_runtime_poll_error] = useState("");
      const [runtime_logs_open, set_runtime_logs_open] = useState(false);
      const [qr_failed, set_qr_failed] = useState(false);
      const [manual_open, set_manual_open] = useState(false);
      const data_loaded = data !== null;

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
          set_runtime(payload.runtime || null);
          set_runtime_error("");
          set_runtime_poll_error("");
          set_qr_failed(false);
        } catch (cause) {
          set_load_error(cause && cause.message ? cause.message : "网络错误");
        } finally {
          set_loading(false);
        }
      }

      useEffect(() => { load(); }, []);

      useEffect(() => {
        if (!data_loaded) return undefined;
        let cancelled = false;
        async function refresh_runtime_status() {
          try {
            const response = await fetch(RUNTIME_API, { credentials: "same-origin", cache: "no-store" });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
            if (cancelled) return;
            set_runtime(payload.runtime || null);
            set_runtime_poll_error("");
          } catch (cause) {
            if (!cancelled) set_runtime_poll_error(`运行时状态刷新失败：${cause && cause.message ? cause.message : "网络错误"}`);
          }
        }
        const timer = setInterval(refresh_runtime_status, 2000);
        return () => { cancelled = true; clearInterval(timer); };
      }, [data_loaded]);

      useEffect(() => {
        set_qr_failed(false);
      }, [runtime && runtime.qr ? runtime.qr.updated_ms : 0]);

      function clear_messages() {
        set_notice(null);
        set_error("");
        set_field_error("");
      }

      function show_notice(kind, text) {
        notice_seq.current += 1;
        set_notice({ kind, text, seq: notice_seq.current });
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

      function patch_master(value) {
        clear_messages();
        set_draft(prev => {
          const trimmed = value.trim();
          const whitelist = (prev.access.whitelist || []).filter(item => !item || item.qq !== trimmed);
          return { ...prev, access: { ...prev.access, master: value, whitelist } };
        });
      }

      function toggle_token_clear() {
        clear_messages();
        set_token("");
        set_clear_token(prev => !prev);
      }

      function apply_runtime_payload(payload, sync_onebot) {
        if (!payload || typeof payload !== "object") return;
        if (payload.runtime) set_runtime(payload.runtime);
        set_data(prev => {
          if (!prev) return prev;
          const next = { ...prev };
          if (sync_onebot && payload.values) next.values = payload.values;
          if (sync_onebot && payload.meta) next.meta = payload.meta;
          if (Array.isArray(payload.event_options)) next.event_options = payload.event_options;
          if (payload.plugin) next.plugin = payload.plugin;
          if (payload.runtime) next.runtime = payload.runtime;
          return next;
        });
        if (sync_onebot && payload.values && payload.values.onebot) {
          set_draft(prev => prev === null ? prev : ({
            ...prev,
            onebot: { ...prev.onebot, url: payload.values.onebot.url, botUin: payload.values.onebot.botUin },
          }));
          set_token("");
          set_clear_token(false);
        }
      }

      async function runtime_action(kind) {
        clear_messages();
        set_runtime_error("");
        set_runtime_poll_error("");
        if (kind === "start") {
          const uin = String(draft.onebot.botUin || "").trim();
          if (!/^\d{5,11}$/.test(uin)) {
            set_runtime_error("请先填写 5–11 位机器人 QQ 号");
            return;
          }
          if (uin === "123456" || uin === "654321") {
            set_runtime_error("不能使用模板占位 QQ 号");
            return;
          }
        }
        set_runtime_busy(kind);
        try {
          const response = await fetch(`${RUNTIME_API}/${kind}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json", "x-requested-with": "dsh-qq" },
            body: JSON.stringify(kind === "start" ? { botUin: String(draft.onebot.botUin).trim() } : {}),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) {
            set_runtime_error(payload.error || `操作失败（HTTP ${response.status}）`);
            if (typeof payload.field === "string" && payload.field !== "") set_field_error(payload.field);
            return;
          }
          apply_runtime_payload(payload, kind === "start");
          show_notice("success", kind === "start" ? "Napuketto 已启动，等待 QQ 登录" : "Napuketto 已停止");
        } catch (cause) {
          set_runtime_error(`操作失败：${cause && cause.message ? cause.message : "网络错误"}`);
        } finally {
          set_runtime_busy("");
        }
      }

      if (loading) {
        return h("div", { className: "dsh_qq_root" },
          h("style", null, CSS),
          h("div", { className: "dsh_qq_loading", role: "status", "aria-label": "正在读取配置" },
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
          h("div", { className: "dsh_qq_banner dsh_qq_banner_error", role: "alert" }, `读取配置失败：${load_error || "未知错误"}`),
          h("div", { className: "dsh_qq_actions dsh_qq_actions_wide" },
            h("button", { type: "button", className: "dsh_qq_btn", onClick: load }, "重试")
          )
        );
      }

      const original = to_draft(data.values);
      const event_options = Array.isArray(data.event_options) ? data.event_options : [];
      const dirty = JSON.stringify(draft) !== JSON.stringify(original) || token !== "" || clear_token;
      const bad = (name) => field_error === name;
      const field_hint = (name) => (bad(name) ? error : "");
      const owner_server_bad = bad("access.owners");
      const guest_server_bad = bad("access.guests");
      const master_invalid = owner_server_bad && (!/^\d{5,12}$/.test(draft.access.master.trim()) || draft.access.master.trim() === "");
      const master_bad = bad("access.master") || master_invalid;
      const whitelist_bad = (owner_server_bad && !master_invalid) || guest_server_bad;
      const markdown_mode = draft.reply.plainMarkdown === false;
      const wait_checks_visible = Number(draft.reply.turnTimeoutMs) > 0 || draft.randomWake.enabled;
      const rt_state = runtime && runtime.state ? runtime.state : "loading";
      const rt_running = Boolean(runtime && (
        runtime.supervisor && runtime.supervisor.alive
        || runtime.account && runtime.account.alive
        || ["online", "starting", "waiting_scan", "restarting"].includes(rt_state)
      ));
      const rt_transition = runtime_busy !== "" || ["installing", "starting", "stopping"].includes(rt_state);
      const rt_unavailable = !runtime || ["unsupported", "missing_node", "missing_pnpm", "error"].includes(rt_state);
      const rt_problem = runtime_error
        || (runtime && runtime.error ? runtime.error : "")
        || (rt_state === "missing_node" && runtime && runtime.node && runtime.node.error ? runtime.node.error : "")
        || (rt_state === "missing_pnpm" && runtime && runtime.pnpm && runtime.pnpm.error ? runtime.pnpm.error : "")
        || runtime_poll_error;
      const rt_action_label = runtime_busy === "start"
        ? "启动中…"
        : rt_state === "not_installed"
          ? "下载并启动"
          : rt_state === "installing"
            ? "正在下载…"
            : "启动";
      const rt_show_qr = Boolean(runtime && runtime.qr && runtime.qr.available && rt_state !== "online");

      async function save_now() {
        set_saving(true);
        clear_messages();
        try {
          const body = {
            ...draft,
            onebot: { ...draft.onebot },
            access: {
              owners: owners_payload(draft.access),
              guests: guests_payload(draft.access),
              groups: [...draft.access.groups],
              triggerNames: [...draft.access.triggerNames],
            },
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
            const failed_field = typeof payload.field === "string" ? payload.field : "";
            set_field_error(failed_field);
            if (is_advanced_field(failed_field)) set_advanced_open(true);
            return;
          }
          set_data(prev => ({
            ...prev,
            values: payload.values,
            meta: payload.meta,
            event_options: Array.isArray(payload.event_options) ? payload.event_options : event_options,
            ...(payload.plugin ? { plugin: payload.plugin } : {}),
          }));
          set_draft(to_draft(payload.values));
          set_token("");
          set_clear_token(false);
          if (payload.changed && payload.changed.reload_required) {
            show_notice("warn", "已保存，重启 DSH 后生效");
          } else if (payload.changed && payload.changed.hot_changed) {
            show_notice("success", "已保存，约 5 秒内生效");
          } else {
            show_notice("info", "已保存");
          }
        } catch (cause) {
          set_error(`保存失败：${cause && cause.message ? cause.message : "网络错误"}`);
        } finally {
          set_saving(false);
        }
      }

      function request_save() {
        clear_messages();
        const master = draft.access.master.trim();
        const whitelist = draft.access.whitelist || [];
        if (master === "" && whitelist.length > 0) {
          set_error("填写个人白名单前，请先填写主人 QQ 号");
          set_field_error("access.master");
          return;
        }
        if (master !== "" && !/^\d{5,12}$/.test(master)) {
          set_error("主人 QQ 号应为 5–12 位数字");
          set_field_error("access.master");
          return;
        }
        const bad_whitelist = whitelist.find(item => !item || !/^\d{5,12}$/.test(String(item.qq || "").trim()));
        if (bad_whitelist !== undefined) {
          set_error(`个人白名单中的“${bad_whitelist ? bad_whitelist.qq : ""}”不是有效的 QQ 号（5–12 位数字）`);
          set_field_error(bad_whitelist && bad_whitelist.role === "guest" ? "access.guests" : "access.owners");
          return;
        }
        const seen_whitelist = new Set();
        for (const item of whitelist) {
          const qq = String(item.qq).trim();
          if (qq === master) {
            set_error(`QQ 号“${qq}”已经填写在主人 QQ 号中，不要重复添加`);
            set_field_error(item.role === "guest" ? "access.guests" : "access.owners");
            return;
          }
          if (seen_whitelist.has(qq)) {
            set_error(`个人白名单中 QQ 号“${qq}”重复`);
            set_field_error(item.role === "guest" ? "access.guests" : "access.owners");
            return;
          }
          seen_whitelist.add(qq);
        }
        if (whitelist.filter(item => item.role === "guest").length > 500) {
          set_error("访客白名单最多 500 个");
          set_field_error("access.guests");
          return;
        }
        const before_groups = new Set(data.values.access.groups || []);
        const added = draft.access.groups.filter(item => !before_groups.has(item));
        if (added.length > 0) {
          set_confirm_groups(added);
          return;
        }
        save_now();
      }

      const token_placeholder = clear_token
        ? "保存后清除令牌"
        : data.meta.token_source === "config"
          ? "已保存，留空保持不变"
          : data.meta.token_source === "snowluma"
            ? "留空使用 SnowLuma 令牌"
            : "未设置令牌";

      return h("div", { className: "dsh_qq_root dsh_qq_pinned" },
        h("style", null, CSS),
        h("div", { className: "dsh_qq_scroll" },
        h(Hero, { plugin: data.plugin || {} }),

        error ? h("div", { className: "dsh_qq_banner dsh_qq_banner_error", role: "alert" }, error) : null,
        notice ? h(Toast, {
          key: `notice-${notice.seq}`,
          text: notice.text,
          tone: notice.kind === "warn" ? undefined : "success",
          icon: notice.kind === "warn" ? h(IconWarningOutlineRegular, { size: 18 }) : undefined,
          onDone: () => set_notice(null),
        }) : null,

        h(Section, { title: "连接与访问" },
          h(Subsection, { title: "连接", meta: "内置 Napuketto", lead: true },
            h(Row, { label: "机器人 QQ 号", error: field_hint("onebot.botUin") },
              h(Input, { value: draft.onebot.botUin, mono: true, placeholder: "5–11 位数字", bad: bad("onebot.botUin"), ariaLabel: "机器人 QQ 号", onChange: value => patch("onebot", "botUin", value) })
            ),
            h(Row, { label: "Napuketto" },
              h("div", { className: "dsh_qq_runtime" },
                h("div", { className: "dsh_qq_runtime_head" },
                  h("span", { className: "dsh_qq_runtime_status", "data-state": rt_state }, runtime_label(rt_state)),
                  h("span", { className: "dsh_qq_runtime_hint" }, runtime_hint(runtime, draft.onebot.botUin.trim()))
                ),
                h("div", { className: "dsh_qq_runtime_actions" },
                  rt_running ? h("button", {
                    type: "button",
                    className: "dsh_qq_btn",
                    disabled: rt_transition,
                    onClick: () => runtime_action("stop"),
                  }, runtime_busy === "stop" ? "正在停止…" : "停止") : null,
                  !rt_running ? h("button", {
                    type: "button",
                    className: "dsh_qq_btn dsh_qq_btn_primary",
                    disabled: rt_transition || rt_unavailable,
                    onClick: () => runtime_action("start"),
                  }, rt_action_label) : null,
                  h("button", {
                    type: "button",
                    className: "dsh_qq_btn",
                    "aria-expanded": runtime_logs_open,
                    onClick: () => set_runtime_logs_open(value => !value),
                  }, runtime_logs_open ? "收起日志" : "查看日志")
                ),
                rt_show_qr ? h("div", { className: "dsh_qq_runtime_qr" },
                  h("img", {
                    key: runtime.qr.updated_ms,
                    src: `${RUNTIME_API}/qr?v=${runtime.qr.updated_ms}`,
                    alt: "QQ 登录二维码",
                    onLoad: () => set_qr_failed(false),
                    onError: () => set_qr_failed(true),
                  }),
                  qr_failed
                    ? h("div", { className: "dsh_qq_error", role: "alert" }, "二维码读取失败，等待下一次刷新")
                    : h("span", { className: "dsh_qq_runtime_hint" }, "二维码过期后会自动刷新，请使用手机 QQ 扫码")
                ) : null,
                rt_problem ? h("div", { className: "dsh_qq_error", role: "alert" }, rt_problem) : null,
                runtime_logs_open ? h("pre", { className: "dsh_qq_runtime_logs" }, runtime && runtime.logs ? runtime.logs : "暂无日志") : null
              )
            ),
            h("div", { className: "dsh_qq_runtime_manual_open" },
              h("button", {
                type: "button",
                className: "dsh_qq_disclosure",
                "aria-expanded": manual_open,
                "aria-controls": "dsh_qq_manual",
                onClick: () => set_manual_open(value => !value),
              }, h("span", null, manual_open ? "收起手动连接配置" : "手动配置 OneBot"), h(ChevronIcon))
            ),
            manual_open ? h("div", { id: "dsh_qq_manual", className: "dsh_qq_runtime_manual" },
              h(Row, { label: "OneBot 地址", error: field_hint("onebot.url") },
                h(Input, { value: draft.onebot.url, mono: true, placeholder: "ws://127.0.0.1:3001/", bad: bad("onebot.url"), ariaLabel: "OneBot 地址", onChange: value => patch("onebot", "url", value) })
              ),
              h(Row, { label: "机器人 QQ 号", error: field_hint("onebot.botUin") },
                h(Input, { value: draft.onebot.botUin, mono: true, placeholder: "5–12 位数字", bad: bad("onebot.botUin"), ariaLabel: "机器人 QQ 号", onChange: value => patch("onebot", "botUin", value) })
              ),
              h(Row, { label: "OneBot 令牌", error: field_hint("onebot.token") },
                h("div", { className: "dsh_qq_action_row" },
                  h(Input, {
                    type: "password",
                    value: token,
                    disabled: clear_token,
                    bad: bad("onebot.token"),
                    placeholder: token_placeholder,
                    ariaLabel: "OneBot 令牌",
                    onChange: (value) => { clear_messages(); set_token(value); if (value !== "") set_clear_token(false); },
                  }),
                  data.meta.token_in_config ? h("button", {
                    type: "button",
                    className: "dsh_qq_btn",
                    "aria-label": clear_token ? "撤销清除令牌" : "清除已保存的令牌",
                    onClick: toggle_token_clear,
                  }, clear_token ? "撤销" : "清除") : null
                )
              )
            ) : null
          ),
          h(Subsection, { title: "身份与访问控制" },
            h(Row, { label: "主人 QQ 号", error: master_bad ? error : "" },
              h(Input, { value: draft.access.master, mono: true, placeholder: "5–12 位数字", bad: master_bad, ariaLabel: "主人 QQ 号", onChange: patch_master })
            ),
            h(Row, { label: "个人白名单", top: true },
              h(WhitelistField, {
                value: draft.access.whitelist,
                onChange: value => patch("access", "whitelist", value),
                master: draft.access.master,
                error: whitelist_bad ? error : "",
              })
            ),
            h(Row, { label: "群白名单", top: true },
              h(ListField, { value: draft.access.groups, onChange: value => patch("access", "groups", value), placeholder: "输入群号", ariaLabel: "群白名单", mono: true, error: field_hint("access.groups") })
            ),
            h(Row, { label: "群聊唤醒词", top: true },
              h(ListField, { value: draft.access.triggerNames, onChange: value => patch("access", "triggerNames", value), placeholder: "输入唤醒词", ariaLabel: "群聊唤醒词", error: field_hint("access.triggerNames") })
            )
          )
        ),

        h(Section, { title: "回复与图片" },
          h(Subsection, { lead: true },
            h(Row, { label: "回复格式", error: field_hint("reply.plainMarkdown") },
              h("div", { className: "dsh_qq_segments", role: "radiogroup", "aria-label": "回复格式" },
                h("button", {
                  type: "button",
                  role: "radio",
                  "aria-checked": draft.reply.plainMarkdown !== false,
                  className: "dsh_qq_segment",
                  onClick: () => patch("reply", "plainMarkdown", true),
                }, "纯文本"),
                h("button", {
                  type: "button",
                  role: "radio",
                  "aria-checked": draft.reply.plainMarkdown === false,
                  className: "dsh_qq_segment",
                  onClick: () => patch("reply", "plainMarkdown", false),
                }, "Markdown")
              )
            ),
            h(Row, { label: "单条字数上限", error: field_hint("reply.chunkChars") },
              h(NumberField, { value: draft.reply.chunkChars, bad: bad("reply.chunkChars"), ariaLabel: "单条字数上限", unit: "字", min: 100, max: 4000, onChange: value => patch("reply", "chunkChars", value) })
            ),
            h(Row, { label: "最大气泡数", error: field_hint("reply.maxBubbles") },
              h(NumberField, { value: draft.reply.maxBubbles, bad: bad("reply.maxBubbles"), ariaLabel: "最大气泡数", unit: "条", min: 1, max: 20, onChange: value => patch("reply", "maxBubbles", value) })
            )
          ),
          markdown_mode ? h(Subsection, { title: "长回复图片", meta: "使用 Markdown 时生效" },
            h(Row, { label: "主题预设", error: field_hint("render.theme"), end: true },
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
            h(Row, { label: "图片宽度", error: field_hint("render.width") },
              h(NumberField, { value: draft.render.width, bad: bad("render.width"), ariaLabel: "图片宽度像素", unit: "px", min: 480, max: 2400, onChange: value => patch("render", "width", value) })
            ),
            h(Row, { label: "分页", error: field_hint("render.paginate"), end: true },
              h(Switch, { checked: draft.render.paginate !== false, label: "分页", onChange: value => patch("render", "paginate", value) })
            ),
            draft.render.paginate !== false ? h(Row, { label: "分页方式", error: field_hint("render.paginateMode") },
              h("select", {
                className: "dsh_qq_input dsh_qq_input_bare dsh_qq_select",
                value: draft.render.paginateMode === "pack_siblings" ? "pack_siblings" : "strict",
                "aria-label": "分页方式",
                onChange: event => patch("render", "paginateMode", event.target.value),
              },
                h("option", { value: "strict" }, "严格原子"),
                h("option", { value: "pack_siblings" }, "紧凑拼页")
              )
            ) : null,
            draft.render.paginate !== false ? h(Row, { label: "每张最大高度", error: field_hint("render.maxPageHeight") },
              h(NumberField, { value: draft.render.maxPageHeight, bad: bad("render.maxPageHeight"), ariaLabel: "每张最大高度像素", unit: "px", min: 400, max: 3000, onChange: value => patch("render", "maxPageHeight", value) })
            ) : null,
            h(Row, { label: "正文字号", error: field_hint("render.fontSize") },
              h(NumberField, { value: draft.render.fontSize, bad: bad("render.fontSize"), ariaLabel: "正文字号像素", unit: "px", min: 16, max: 40, onChange: value => patch("render", "fontSize", value) })
            )
          ) : null
        ),

        h(Section, { title: "主动行为" },
          h(Subsection, { title: "免打扰", lead: true },
            h(Row, { label: "免打扰", error: field_hint("quietHours.enabled"), end: true },
              h(Switch, { checked: draft.quietHours.enabled, label: "免打扰开关", onChange: value => patch("quietHours", "enabled", value) })
            ),
            draft.quietHours.enabled ? h(Fragment, null,
              h(Row, { label: "开始时间", error: field_hint("quietHours.start") },
                h(Input, { type: "time", value: draft.quietHours.start, bad: bad("quietHours.start"), ariaLabel: "免打扰开始时间", onChange: value => patch("quietHours", "start", value) })
              ),
              h(Row, { label: "结束时间", error: field_hint("quietHours.end") },
                h(Input, { type: "time", value: draft.quietHours.end, bad: bad("quietHours.end"), ariaLabel: "免打扰结束时间", onChange: value => patch("quietHours", "end", value) })
              )
            ) : null
          ),
          h(Subsection, { title: "睡前与醒后" },
            h(Row, { label: "睡前与醒后唤醒", error: field_hint("wake.sleep.enabled"), end: true },
              h(Switch, { checked: draft.wake.sleep.enabled, label: "睡前与醒后唤醒", onChange: value => patch_sleep("enabled", value) })
            ),
            draft.wake.sleep.enabled ? h(Fragment, null,
              h(Row, { label: "睡前提前", error: field_hint("wake.sleep.bedBeforeMinutes") },
                h(NumberField, { value: draft.wake.sleep.bedBeforeMinutes, bad: bad("wake.sleep.bedBeforeMinutes"), ariaLabel: "睡前提前分钟", unit: "分钟", min: 0, max: 240, onChange: value => patch_sleep("bedBeforeMinutes", value) })
              ),
              h(Row, { label: "醒后延迟", error: field_hint("wake.sleep.wakeAfterMinutes") },
                h(NumberField, { value: draft.wake.sleep.wakeAfterMinutes, bad: bad("wake.sleep.wakeAfterMinutes"), ariaLabel: "醒后延迟分钟", unit: "分钟", min: 0, max: 240, onChange: value => patch_sleep("wakeAfterMinutes", value) })
              ),
              h(Row, { label: "对群聊生效", error: field_hint("wake.sleep.group"), end: true },
                h(Switch, { checked: draft.wake.sleep.group !== false, label: "群聊作息唤醒", onChange: value => patch_sleep("group", value) })
              ),
              h(Row, { label: "对访客生效", error: field_hint("wake.sleep.guests"), end: true },
                h(Switch, { checked: draft.wake.sleep.guests !== false, label: "访客作息唤醒", onChange: value => patch_sleep("guests", value) })
              )
            ) : null
          ),
          h(Subsection, { title: "随机唤醒" },
            h(Row, { label: "随机唤醒", error: field_hint("randomWake.enabled"), end: true },
              h(Switch, { checked: draft.randomWake.enabled, label: "随机唤醒开关", onChange: value => patch("randomWake", "enabled", value) })
            ),
            draft.randomWake.enabled ? h(Fragment, null,
              h(Row, { label: "私聊随机唤醒", error: field_hint("randomWake.private"), end: true },
                h(Switch, { checked: draft.randomWake.private, label: "私聊随机唤醒", onChange: value => patch("randomWake", "private", value) })
              ),
              h(Row, { label: "群聊随机唤醒", error: field_hint("randomWake.group"), end: true },
                h(Switch, { checked: draft.randomWake.group, label: "群聊随机唤醒", onChange: value => patch("randomWake", "group", value) })
              ),
              h(Row, { label: "平均间隔", error: field_hint("randomWake.meanMinutes") },
                h(NumberField, { value: draft.randomWake.meanMinutes, bad: bad("randomWake.meanMinutes"), ariaLabel: "随机唤醒平均间隔分钟", unit: "分钟", min: 1, max: 10080, onChange: value => patch("randomWake", "meanMinutes", value) })
              ),
              h(Row, { label: "最短间隔", error: field_hint("randomWake.minMinutes") },
                h(NumberField, { value: draft.randomWake.minMinutes, bad: bad("randomWake.minMinutes"), ariaLabel: "随机唤醒最短间隔分钟", unit: "分钟", min: 0, max: 10080, onChange: value => patch("randomWake", "minMinutes", value) })
              ),
              h(Row, { label: "最长间隔", error: field_hint("randomWake.maxMinutes") },
                h(NumberField, { value: draft.randomWake.maxMinutes, bad: bad("randomWake.maxMinutes"), ariaLabel: "随机唤醒最长间隔分钟", unit: "分钟", min: 1, max: 10080, onChange: value => patch("randomWake", "maxMinutes", value) })
              ),
              h(Row, { label: "每日上限", error: field_hint("randomWake.dailyMax") },
                h(NumberField, { value: draft.randomWake.dailyMax, bad: bad("randomWake.dailyMax"), ariaLabel: "随机唤醒每日上限", unit: "次", min: 0, max: 100, onChange: value => patch("randomWake", "dailyMax", value) })
              )
            ) : null
          ),
          h(Subsection, { title: "事件唤醒" },
            h(Row, { label: "唤醒事件", top: true },
              h(EventListField, { value: draft.wake.on, onChange: value => patch("wake", "on", value), options: event_options, ariaLabel: "唤醒事件", error: field_hint("wake.on") })
            ),
            h(Row, { label: "记录事件", top: true },
              h(EventListField, { value: draft.wake.log, onChange: value => patch("wake", "log", value), options: event_options, ariaLabel: "记录事件", error: field_hint("wake.log") })
            ),
            h(Row, { label: "事件冷却时间", error: field_hint("wake.cooldownMs") },
              h(SecondsField, { value: draft.wake.cooldownMs, bad: bad("wake.cooldownMs"), ariaLabel: "事件冷却时间秒", minMs: 0, maxMs: 3600000, onChange: value => patch("wake", "cooldownMs", value) })
            )
          )
        ),

        h(Section, { title: "人设与上下文" },
          h(Subsection, { title: "人设与工作区", lead: true },
            h(Row, { label: "人设目录", error: field_hint("persona") },
              h(Input, { value: draft.persona, mono: true, placeholder: "default", bad: bad("persona"), ariaLabel: "人设目录", onChange: value => patch_top("persona", value) })
            ),
            h(Row, { label: "人设根目录", error: field_hint("personasRoot") },
              h(Input, { value: draft.personasRoot, mono: true, bad: bad("personasRoot"), ariaLabel: "人设根目录", onChange: value => patch_top("personasRoot", value) })
            ),
            h(Row, { label: "工作区根目录", error: field_hint("workspaceRoot") },
              h(Input, { value: draft.workspaceRoot, mono: true, bad: bad("workspaceRoot"), ariaLabel: "工作区根目录", onChange: value => patch_top("workspaceRoot", value) })
            )
          ),
          h(Subsection, { title: "自动交接" },
            h(Row, { label: "自动交接", error: field_hint("handover.enabled"), end: true },
              h(Switch, { checked: draft.handover.enabled, label: "自动交接开关", onChange: value => patch("handover", "enabled", value) })
            ),
            draft.handover.enabled ? h(Fragment, null,
              h(Row, { label: "上下文阈值", error: field_hint("handover.contextPercent") },
                h(NumberField, { value: draft.handover.contextPercent, bad: bad("handover.contextPercent"), ariaLabel: "自动交接上下文阈值百分比", unit: "%", min: 1, max: 100, onChange: value => patch("handover", "contextPercent", value) })
              ),
              h(Row, { label: "模型请求体阈值", error: field_hint("handover.packageMb") },
                h(NumberField, { value: draft.handover.packageMb, bad: bad("handover.packageMb"), ariaLabel: "自动交接模型请求体阈值 MB", unit: "MB", min: 1, max: 1024, onChange: value => patch("handover", "packageMb", value) })
              )
            ) : null
          )
        ),

        h(Section, { title: "表情" },
          h(Subsection, { title: "表情资源", meta: "路径改动需重启", lead: true },
            h(Row, { label: "表情目录", error: field_hint("stickers.dir") },
              h(Input, { value: draft.stickers.dir, mono: true, bad: bad("stickers.dir"), ariaLabel: "表情目录", onChange: value => patch("stickers", "dir", value) })
            ),
            h(Row, { label: "向量脚本路径", error: field_hint("stickerEmbed.script") },
              h(Input, { value: draft.stickerEmbed.script, mono: true, placeholder: "留空则不启用", bad: bad("stickerEmbed.script"), ariaLabel: "向量脚本路径", onChange: value => patch("stickerEmbed", "script", value) })
            ),
            h(Row, { label: "向量脚本 Node 路径", error: field_hint("stickerEmbed.node") },
              h(Input, { value: draft.stickerEmbed.node, mono: true, placeholder: "留空使用默认 node", bad: bad("stickerEmbed.node"), ariaLabel: "向量脚本 Node 路径", onChange: value => patch("stickerEmbed", "node", value) })
            ),
            h(Row, { label: "表情提示阈值", error: field_hint("wake.stickerHintAfter") },
              h(NumberField, { value: draft.wake.stickerHintAfter, bad: bad("wake.stickerHintAfter"), ariaLabel: "表情提示阈值", unit: "条", min: 0, max: 100, onChange: value => patch("wake", "stickerHintAfter", value) })
            )
          ),
          h(Subsection, { title: "表情描述", meta: "需重启" },
            h(Row, { label: "表情描述", error: field_hint("caption.enabled"), end: true },
              h(Switch, { checked: draft.caption.enabled, label: "表情描述开关", onChange: value => patch("caption", "enabled", value) })
            ),
            draft.caption.enabled ? h(Fragment, null,
              h(Row, { label: "描述工作目录", error: field_hint("caption.cwd") },
                h(Input, { value: draft.caption.cwd, mono: true, placeholder: "留空使用默认目录", bad: bad("caption.cwd"), ariaLabel: "表情描述工作目录", onChange: value => patch("caption", "cwd", value) })
              ),
              h(Row, { label: "每批描述数量", error: field_hint("caption.batch") },
                h(NumberField, { value: draft.caption.batch, bad: bad("caption.batch"), ariaLabel: "每批表情描述数量", unit: "张", min: 1, max: 1000, onChange: value => patch("caption", "batch", value) })
              ),
              h(Row, { label: "每批间隔", error: field_hint("caption.gapMs") },
                h(SecondsField, { value: draft.caption.gapMs, bad: bad("caption.gapMs"), ariaLabel: "表情描述每批间隔秒", minMs: 0, maxMs: 600000, onChange: value => patch("caption", "gapMs", value) })
              )
            ) : null
          )
        ),

        h(Section, {
          title: "高级",
          action: h("button", {
            type: "button",
            className: "dsh_qq_disclosure",
            "aria-expanded": advanced_open,
            "aria-controls": "dsh_qq_advanced",
            onClick: () => set_advanced_open(value => !value),
          }, h("span", null, advanced_open ? "收起" : "展开"), h(ChevronIcon))
        },
          advanced_open ? h("div", { id: "dsh_qq_advanced", className: "dsh_qq_advanced" },
            h(Subsection, { title: "唤醒节奏", lead: true },
              h(Row, { label: "群聊醒着窗口", error: field_hint("wake.groupAwakeMs") },
                h(SecondsField, { value: draft.wake.groupAwakeMs, bad: bad("wake.groupAwakeMs"), ariaLabel: "群聊醒着窗口秒", minMs: 0, maxMs: 86400000, onChange: value => patch("wake", "groupAwakeMs", value) })
              ),
              h(Row, { label: "群聊打包节拍", error: field_hint("wake.groupTriggerMs") },
                h(SecondsField, { value: draft.wake.groupTriggerMs, bad: bad("wake.groupTriggerMs"), ariaLabel: "群聊打包节拍秒", minMs: 1000, maxMs: 3600000, onChange: value => patch("wake", "groupTriggerMs", value) })
              ),
              h(Row, { label: "私聊积攒时间", error: field_hint("wake.privateGapMs") },
                h(SecondsField, { value: draft.wake.privateGapMs, bad: bad("wake.privateGapMs"), ariaLabel: "私聊积攒时间秒", minMs: 1000, maxMs: 3600000, onChange: value => patch("wake", "privateGapMs", value) })
              ),
              h(Row, { label: "输入状态顺延", error: field_hint("wake.inputStatusTtlMs") },
                h(SecondsField, { value: draft.wake.inputStatusTtlMs, bad: bad("wake.inputStatusTtlMs"), ariaLabel: "输入状态顺延秒", minMs: 1000, maxMs: 600000, onChange: value => patch("wake", "inputStatusTtlMs", value) })
              ),
              h(Row, { label: "日志去重时间", error: field_hint("wake.logDedupeMs") },
                h(SecondsField, { value: draft.wake.logDedupeMs, bad: bad("wake.logDedupeMs"), ariaLabel: "日志去重时间秒", minMs: 0, maxMs: 3600000, onChange: value => patch("wake", "logDedupeMs", value) })
              )
            ),
            wait_checks_visible ? h(Subsection, { title: "等待与检查" },
              h(Row, { label: "收尾超时", error: field_hint("reply.turnTimeoutMs"), end: true },
                h(Switch, { checked: Number(draft.reply.turnTimeoutMs) > 0, label: "启用收尾超时", onChange: value => patch("reply", "turnTimeoutMs", value ? 600000 : 0) })
              ),
              Number(draft.reply.turnTimeoutMs) > 0 ? h(Row, { label: "超时时间", error: field_hint("reply.turnTimeoutMs") },
                h(SecondsField, { value: draft.reply.turnTimeoutMs, bad: bad("reply.turnTimeoutMs"), ariaLabel: "单轮收尾超时秒", minMs: 1, maxMs: 3600000, onChange: value => patch("reply", "turnTimeoutMs", value) })
              ) : null,
              draft.randomWake.enabled ? h(Row, { label: "随机唤醒检查间隔", error: field_hint("randomWake.tickSeconds") },
                h(NumberField, { value: draft.randomWake.tickSeconds, bad: bad("randomWake.tickSeconds"), ariaLabel: "随机唤醒检查间隔秒", unit: "秒", min: 5, max: 3600, onChange: value => patch("randomWake", "tickSeconds", value) })
              ) : null
            ) : null,
            h(Subsection, { title: "唤醒消息附带信息", meta: "添加到发给模型的提示词开头" },
              h(Row, { label: "时间标记", error: field_hint("promptInjection.time"), end: true },
                h(Switch, { checked: draft.promptInjection.time, label: "唤醒提示词时间标记", onChange: value => patch("promptInjection", "time", value) })
              ),
              h(Row, { label: "聊天类型", error: field_hint("promptInjection.chatType"), end: true },
                h(Switch, { checked: draft.promptInjection.chatType, label: "唤醒提示词聊天类型标记", onChange: value => patch("promptInjection", "chatType", value) })
              ),
              h(Row, { label: "会话身份", error: field_hint("promptInjection.identity"), end: true },
                h(Switch, { checked: draft.promptInjection.identity, label: "唤醒提示词会话身份标记", onChange: value => patch("promptInjection", "identity", value) })
              )
            )
          ) : null
        )
        ),

        h("div", { className: "dsh_qq_footer" },
          h("div", { className: "dsh_qq_footer_info", role: "status" }, dirty ? "有未保存的修改" : ""),
          h("div", { className: "dsh_qq_actions" },
            h("button", { type: "button", className: "dsh_qq_btn", disabled: saving, onClick: () => { if (!dirty || window.confirm("放弃未保存的修改并重新读取 config.json？")) load(); } }, "重新读取"),
            h("button", { type: "button", className: "dsh_qq_btn dsh_qq_btn_primary", disabled: !dirty || saving, onClick: request_save }, saving ? "保存中…" : "保存")
          )
        ),

        confirm_groups ? h("div", { className: "dsh_qq_overlay", role: "dialog", "aria-modal": "true", "aria-label": "确认新增群白名单" },
          h("div", { className: "dsh_qq_dialog" },
            h("h3", { className: "dsh_qq_dialog_title" }, "新增群白名单"),
            h("p", { className: "dsh_qq_dialog_body" }, `保存后以下群可以触发机器人：${confirm_groups.join("、")}`),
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
