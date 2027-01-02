/**
 * tests/unit/ui-accessibility.test.ts
 *
 * Round-two usability contract: form errors are announced and tied to the
 * field, controls look and behave pressable, and floating panels keep a
 * touch-sized close target.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { FormStatus } from "@/components/ui/FormStatus";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf-8");

describe("form fields", () => {
  it("ties an Input error to the field and announces it", () => {
    const html = renderToStaticMarkup(
      h(Input, { label: "名称", name: "name", error: "名称不能为空" }),
    );
    expect(html).toContain('aria-invalid="true"');
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain('role="alert"');
    expect(html).toContain("名称不能为空");
  });

  it("ties an Input hint instead of marking the field invalid", () => {
    const html = renderToStaticMarkup(
      h(Input, { label: "名称", name: "name", hint: "用于展示" }),
    );
    expect(html).not.toContain('aria-invalid="true"');
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain("用于展示");
  });

  it("does the same for Textarea and Select", () => {
    const textarea = renderToStaticMarkup(
      h(Textarea, { label: "说明", name: "note", error: "太长了" }),
    );
    expect(textarea).toContain('aria-invalid="true"');
    expect(textarea).toContain('role="alert"');
    const select = renderToStaticMarkup(
      h(Select, { label: "类型", name: "kind", hint: "选择协议" }, h("option", null, "OpenAI")),
    );
    const describedBy = select.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(select).toContain(`id="${describedBy}"`);
  });

  it("generates an id when neither id nor name is supplied", () => {
    const html = renderToStaticMarkup(h(Input, { label: "无 id", name: undefined }));
    expect(html).toMatch(/<input[^>]*\bid="/);
    expect(html).toMatch(/<label[^>]*\bfor="/);
  });
});

describe("controls and feedback", () => {
  it("buttons show a pointer and press feedback", () => {
    const html = renderToStaticMarkup(h(Button, null, "保存"));
    expect(html).toContain("cursor-pointer");
    expect(html).toContain("active:scale-[0.98]");
  });

  it("FormStatus announces errors and success", () => {
    const error = renderToStaticMarkup(h(FormStatus, { error: "保存失败" }));
    expect(error).toContain('role="alert"');
    const ok = renderToStaticMarkup(h(FormStatus, { saved: true, savedText: "已保存" }));
    expect(ok).toContain('role="status"');
  });

  it("floating panels keep a 44px close target on phones", () => {
    for (const file of ["Modal.tsx", "Sheet.tsx"]) {
      const source = read("src", "components", "ui", file);
      expect(source, `${file} close target`).toContain("h-11 w-11");
      expect(source, `${file} close target shrinks from sm`).toContain("sm:h-9 sm:w-9");
    }
  });

  it("the switch has an expanded touch hit area on phones", () => {
    const source = read("src", "components", "ui", "Switch.tsx");
    expect(source).toContain("after:-inset-x-2");
    expect(source).toContain("after:-inset-y-3");
    expect(source).toContain("sm:after:hidden");
  });

  it("page titles stay in the accessibility tree without a visible headline", () => {
    const layout = read("src", "components", "shared", "PageHeader.tsx");
    expect(layout).toContain('<h2 className="sr-only">');
    expect(layout).toContain("{title}");
    expect(layout).not.toContain("text-xl font-semibold leading-[1.2] tracking-[-0.01em] text-foreground");
    expect(layout).toContain('className="mb-2 text-sm text-muted-foreground"');
    expect(layout).toContain('className="flex shrink-0 flex-wrap items-center gap-2"');
  });
});
