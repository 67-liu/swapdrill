"use client";

import { useEffect, useRef, useState } from "react";

const questions = [
  ["experience", "你的链上交易经验", "Your on-chain trading experience", [
    ["first", "从未做过链上交易", "I have never traded on-chain"],
    ["experienced", "做过链上交易", "I have traded on-chain"],
    ["team", "我是项目成员或内部测试者", "I am on the team or testing internally"],
  ]],
  ["assistance", "你如何完成这次体验？", "How did it go?", [
    ["alone", "独立完成", "I finished on my own"],
    ["help", "有人帮助才完成", "I finished with help"],
    ["stopped", "没有完成", "I stopped before finishing"],
  ]],
  ["obstacle", "最先卡在哪里？", "Where did you first get stuck?", [
    ["none", "全程顺利", "Everything went smoothly"],
    ["find", "找不到历史案例", "Finding the example"],
    ["language", "看不懂英文或术语", "Language or unfamiliar terms"],
    ["numbers", "看不懂报价或差额", "Understanding the amounts"],
    ["live", "找不到实时报价入口", "Finding live quotes"],
    ["loading", "加载太慢或请求失败", "Slow loading or a failed request"],
    ["mobile", "手机布局或操作不方便", "Mobile layout or controls"],
    ["other", "其他", "Something else"],
  ]],
  ["takeaway", "卖出数量变成十倍时，怎样估算能换回多少？", "If you sell ten times as many tokens, how would you estimate the return?", [
    ["scale", "直接把小额报价乘十", "Multiply the smaller quote by ten"],
    ["quote", "按新的数量重新询价", "Request a quote for the new size"],
    ["always", "假设单价一定会下降", "Assume the unit price always drops"],
    ["unsure", "还不确定", "I am still unsure"],
  ]],
] as const;

type Phase = "off" | "invite" | "playing" | "review" | "done";
const primary = "w-full rounded-xl bg-gem px-4 py-3 font-bold text-ink disabled:opacity-60";
const link = "min-h-10 text-sm font-semibold text-violet-200 underline underline-offset-4";

export function UserTest() {
  const [phase, setPhase] = useState<Phase>("off");
  const [zh, setZh] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [result, setResult] = useState({ example: false, comparison: false, seconds: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useRef("");
  const flags = useRef({ example: false, comparison: false });
  const elapsed = useRef(0);
  const from = useRef(0);
  const t = (cn: string, en: string) => zh ? cn : en;

  useEffect(() => {
    const mode = new URLSearchParams(location.search).get("test");
    if (mode === "zh" || mode === "en") {
      setZh(mode === "zh");
      setPhase("invite");
    }
  }, []);

  useEffect(() => {
    if (phase === "playing" || phase === "off") dialog.current?.close();
    else dialog.current?.showModal();
  }, [phase]);

  useEffect(() => {
    if (phase !== "playing") return;
    const example = () => { flags.current.example = true; };
    const comparison = () => { flags.current.comparison = true; };
    const visibility = () => {
      if (document.hidden) elapsed.current += performance.now() - from.current;
      else from.current = performance.now();
    };
    window.addEventListener("swapdrill:example-result", example);
    window.addEventListener("swapdrill:quote-comparison", comparison);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("swapdrill:example-result", example);
      window.removeEventListener("swapdrill:quote-comparison", comparison);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [phase]);

  function play() {
    if (phase === "invite") {
      id.current = crypto.randomUUID();
      elapsed.current = 0;
      flags.current = { example: false, comparison: false };
    }
    from.current = performance.now();
    setError(false);
    setPhase("playing");
  }

  function review() {
    elapsed.current += performance.now() - from.current;
    const seconds = Math.min(86400, Math.round(elapsed.current / 1000));
    setResult({ ...flags.current, seconds });
    setPhase("review");
  }

  function exit() {
    setPhase("off");
    const url = new URL(location.href);
    if (url.searchParams.has("test")) {
      url.searchParams.delete("test");
      history.replaceState(history.state, "", url.href);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(false);
    try {
      const response = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(form), id: id.current, ...result,
          consent: form.has("consent"), share: form.has("share"),
        }),
        signal: AbortSignal.timeout(14000),
      });
      if (!response.ok || !(await response.json()).saved) throw new Error();
      setPhase("done");
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const goals = t(
    "找到一个历史案例并作答，再任选一种代币，查看两种卖出金额的实时报价。",
    "Find and answer a recorded example. Then get live quotes for two sale sizes of any one token.",
  );

  return (
    <>
      {phase === "off" && (
        <button type="button" onClick={() => setPhase("invite")} className={link}>
          {t("参加两分钟测试", "Join a 2-minute test")}
        </button>
      )}
      {phase === "playing" && (
        <div lang={zh ? "zh" : "en"} className="h-16">
          <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-4 border-t border-white/15 bg-ink px-3 py-2 text-white shadow-2xl">
            <span className="text-sm font-medium">{t("历史案例 + 两档报价", "Example + two quotes")}</span>
            <button type="button" onClick={review} className="min-h-11 shrink-0 rounded-xl bg-gem px-4 text-sm font-bold text-ink">
              {t("完成或卡住了", "Finish or get stuck?")}
            </button>
          </div>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="trial-title" lang={zh ? "zh" : "en"}
        onCancel={(e) => { e.preventDefault(); if (!saving) exit(); }}
        className="m-auto max-h-[90dvh] w-[min(94vw,32rem)] overflow-y-auto overscroll-contain rounded-3xl border border-white/15 bg-panel p-5 text-left text-base leading-relaxed text-white shadow-xl backdrop:bg-black/80 sm:p-7">
        <div className="mb-3 flex items-center justify-between">
          <span className="font-mono text-sm text-gem">SwapDrill · {t("自愿测试", "User study")}</span>
          <button type="button" className={link} onClick={() => setZh(!zh)}>{t("English", "中文")}</button>
        </div>
        {phase === "invite" && (
          <>
            <h2 id="trial-title" className="text-2xl font-bold">{t("用两分钟试试 SwapDrill", "Try SwapDrill in two minutes")}</h2>
            <p className="my-4">{goals}</p>
            <p className="mb-4 text-white/80">{t("请独立尝试。应用界面为英文，无需登录、连接钱包或交易。完成或遇到困难时，点页面底部的反馈按钮。", "Try on your own. No account, wallet or trade needed. Use the button at the bottom when you finish or get stuck.")}</p>
            <p className="mb-5 text-sm text-white/75">{t("开始后本页会暂记前台用时和两个结果是否出现。只有你确认提交才会发送测试记录和四项选择。不收集姓名、联系方式或钱包地址。可随时关闭页面退出。", "Time on this tab and the two results reached stay here until you choose to send them with four answers. The study collects no names, contact details or wallet addresses. Close the tab to leave at any time.")}</p>
            <button className={primary} type="button" onClick={play}>{t("开始体验", "Start the test")}</button>
            <button className={link + " mt-1 w-full"} type="button" onClick={exit}>{t("不参加，直接使用", "Skip and use the app")}</button>
          </>
        )}
        {phase === "review" && (
          <form onSubmit={submit}>
            <h2 id="trial-title" className="text-2xl font-bold">{t("告诉我们这次体验如何", "How was the experience?")}</h2>
            <p className="my-3 rounded-xl bg-white/5 p-3 text-sm">
              {result.seconds}{t(" 秒", " sec")} · {t("案例", "Example")} {result.example ? "✓" : t("未见结果", "incomplete")} · {t("双报价", "Quote pair")} {result.comparison ? "✓" : t("未见结果", "incomplete")}
            </p>
            <fieldset disabled={saving} className="grid min-w-0 gap-4">
              {questions.map(([name, cn, en, options]) => (
                <label className="block min-w-0 font-semibold" key={name}>
                  {t(cn, en)}
                  <select name={name} defaultValue="" required className="mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-xl border border-white/20 bg-ink px-3 text-base font-normal text-white">
                    <option value="" disabled>{t("请选择", "Choose one")}</option>
                    {options.map(([value, a, b]) => <option key={value} value={value}>{t(a, b)}</option>)}
                  </select>
                </label>
              ))}
              <label className="flex items-start gap-2 text-sm"><input className="mt-1 size-4 shrink-0" type="checkbox" name="consent" required />
                {t("我同意把上述用时、两个结果状态和四项选择匿名提交给项目团队，供改进产品使用。", "I agree to send the time, two result flags and four answers anonymously to the project team for product improvement.")}
              </label>
              <label className="flex items-start gap-2 text-sm"><input className="mt-1 size-4 shrink-0" type="checkbox" name="share" />
                {t("可选，同意在公开参赛材料中计入匿名汇总。", "Optional. Include my anonymous results in public hackathon statistics.")}
              </label>
              {error && <p role="alert" className="text-amber-200">{t("无法确认保存，请检查网络后重试。", "Could not confirm saving. Check your connection and retry.")}</p>}
              <button className={primary} type="submit">{saving ? t("提交中…", "Sending…") : t("提交匿名反馈", "Send feedback")}</button>
              <div className="flex justify-between gap-2">
                <button className={link} type="button" onClick={play}>{t("继续体验", "Keep trying")}</button>
                <button className={link} type="button" onClick={exit}>{t("放弃本次反馈", "Discard feedback")}</button>
              </div>
            </fieldset>
          </form>
        )}
        {phase === "done" && (
          <div role="status">
            <h2 id="trial-title" className="text-2xl font-bold">{t("反馈已保存，谢谢！", "Feedback saved. Thank you!")}</h2>
            <p className="my-4 text-white/75">{t("请勿重复提交。现在可以继续练习或关闭页面。", "Please submit only once. You can keep playing or close this tab.")}</p>
            <button className={primary} type="button" onClick={exit}>{t("返回应用", "Back to the app")}</button>
          </div>
        )}
      </dialog>
    </>
  );
}
