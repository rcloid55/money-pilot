const yen = new Intl.NumberFormat("ja-JP", {
  style: "currency",
  currency: "JPY",
  maximumFractionDigits: 0,
});

const today = new Date();

const defaults = {
  accounts: [
    { id: "cash", name: "現金", type: "cash" },
    { id: "bank", name: "銀行", type: "bank" },
    { id: "card", name: "クレカ", type: "credit_card" },
  ],
  categories: [
    { id: "salary", name: "給与", type: "income", color: "#12765f" },
    { id: "food", name: "食費", type: "expense", color: "#315f9f" },
    { id: "daily", name: "日用品", type: "expense", color: "#6f5a9b" },
    { id: "transport", name: "交通", type: "expense", color: "#477982" },
    { id: "housing", name: "住居", type: "expense", color: "#9a6a16" },
    { id: "subscription", name: "サブスク", type: "expense", color: "#a55b4b" },
    { id: "debt", name: "返済", type: "expense", color: "#b94242" },
  ],
  transactions: [
    { id: crypto.randomUUID(), type: "income", amount: 320000, occurred_on: iso(addDays(today, -8)), category_id: "salary", account_id: "bank", note: "給与" },
    { id: crypto.randomUUID(), type: "expense", amount: 1280, occurred_on: iso(addDays(today, -5)), category_id: "food", account_id: "card", note: "ランチ" },
    { id: crypto.randomUUID(), type: "expense", amount: 6400, occurred_on: iso(addDays(today, -3)), category_id: "daily", account_id: "card", note: "日用品" },
    { id: crypto.randomUUID(), type: "debt_payment", amount: 20000, occurred_on: iso(addDays(today, -2)), category_id: "debt", account_id: "bank", note: "リボ返済" },
  ],
  recurring: [
    { id: crypto.randomUUID(), name: "家賃", amount: 82000, category_id: "housing", account_id: "bank", due_day: 27, frequency: "monthly", active: true },
    { id: crypto.randomUUID(), name: "スマホ", amount: 4800, category_id: "subscription", account_id: "card", due_day: 10, frequency: "monthly", active: true },
  ],
  subscriptions: [
    { id: crypto.randomUUID(), name: "Netflix", amount: 1490, billing_cycle: "monthly", renewal_day: 1, category: "動画", account_id: "card", memo: "", active: true },
    { id: crypto.randomUUID(), name: "Spotify", amount: 980, billing_cycle: "monthly", renewal_day: 20, category: "音楽", account_id: "card", memo: "", active: true },
    { id: crypto.randomUUID(), name: "iCloud+", amount: 1500, billing_cycle: "yearly", renewal_day: 5, renewal_month: 9, category: "クラウド", account_id: "card", memo: "年払い", active: true },
  ],
  debts: [
    { id: crypto.randomUUID(), name: "カード リボ", kind: "revolving", principal_balance: 180000, annual_rate: 15, monthly_payment: 20000, payment_day: 27, active: true },
    { id: crypto.randomUUID(), name: "キャッシング", kind: "cashing", principal_balance: 90000, annual_rate: 18, monthly_payment: 15000, payment_day: 10, active: true },
  ],
};

const state = loadState();
state.view = "dashboard";
state.selectedMonth = settlementMonth(today);

const cloudConfig = window.MONEY_PILOT_CONFIG || {};
const hasCloudConfig = Boolean(
  cloudConfig.supabaseUrl &&
  cloudConfig.supabaseAnonKey
);
let cloudClient = null;
let cloudSession = null;
let cloudStatus = hasCloudConfig ? "接続準備中" : "Supabase未設定";
let cloudSaveTimer = null;
let isApplyingCloudState = false;

const titles = {
  dashboard: "ホーム",
  transactions: "入力",
  fixed: "固定費",
  subscriptions: "サブスク",
  debts: "リボ・借入",
  reports: "レポート",
};

const appView = document.querySelector("#appView");
const viewTitle = document.querySelector("#viewTitle");
const currentMonth = document.querySelector("#currentMonth");
const periodText = document.querySelector("#periodText");
const cloudPanel = document.querySelector("#cloudPanel");

document.querySelector("#navTabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (!button) return;
  state.view = button.dataset.view;
  render();
});

document.querySelector("#prevMonth").addEventListener("click", () => {
  state.selectedMonth = shiftMonth(state.selectedMonth, -1);
  render();
});

document.querySelector("#nextMonth").addEventListener("click", () => {
  state.selectedMonth = shiftMonth(state.selectedMonth, 1);
  render();
});

document.querySelector("#currentMonth").addEventListener("click", () => {
  state.selectedMonth = settlementMonth(today);
  render();
});

cloudPanel.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  await signInToCloud(form.get("email"), form.get("password"));
});

cloudPanel.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-cloud-action]");
  if (!button) return;
  const action = button.dataset.cloudAction;
  if (action === "signup") {
    const form = new FormData(cloudPanel.querySelector("form"));
    await signUpToCloud(form.get("email"), form.get("password"));
  }
  if (action === "signout") await signOutFromCloud();
  if (action === "save") await saveCloudStateNow();
  if (action === "load") await loadCloudState();
});

render();
initCloud();

function loadState() {
  const saved = localStorage.getItem("money-pilot-state");
  if (!saved) return normalizeData(structuredClone(defaults));
  try {
    return normalizeData({ ...structuredClone(defaults), ...JSON.parse(saved) });
  } catch {
    return normalizeData(structuredClone(defaults));
  }
}

function saveState() {
  localStorage.setItem("money-pilot-state", JSON.stringify(serializeState()));
  if (!isApplyingCloudState) scheduleCloudSave();
}

function normalizeData(data) {
  const base = structuredClone(defaults);
  const normalized = { ...base, ...data };
  normalized.accounts = Array.isArray(normalized.accounts) ? normalized.accounts : base.accounts;
  normalized.categories = Array.isArray(normalized.categories) ? normalized.categories : base.categories;
  normalized.transactions = Array.isArray(normalized.transactions) ? normalized.transactions : base.transactions;
  normalized.recurring = Array.isArray(normalized.recurring) ? normalized.recurring : base.recurring;
  normalized.subscriptions = Array.isArray(normalized.subscriptions) ? normalized.subscriptions : base.subscriptions;
  normalized.debts = Array.isArray(normalized.debts) ? normalized.debts : base.debts;
  return normalized;
}

function serializeState() {
  const { view, selectedMonth, ...data } = state;
  return data;
}

async function initCloud() {
  if (!hasCloudConfig) {
    renderCloudPanel();
    return;
  }

  try {
    await loadSupabaseLibrary();
    cloudClient = window.supabase.createClient(cloudConfig.supabaseUrl, cloudConfig.supabaseAnonKey);
    const { data, error } = await cloudClient.auth.getSession();
    if (error) throw error;
    cloudSession = data.session;

    cloudClient.auth.onAuthStateChange(async (_event, session) => {
      cloudSession = session;
      cloudStatus = session ? "クラウド接続中" : "ログインしてください";
      renderCloudPanel();
      if (session) await loadCloudState();
    });

    if (cloudSession) {
      cloudStatus = "クラウド接続中";
      await loadCloudState();
    }
    renderCloudPanel();
  } catch (error) {
    cloudStatus = `接続エラー: ${error.message}`;
    renderCloudPanel();
  }
}

function loadSupabaseLibrary() {
  if (window.supabase?.createClient) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector("[data-supabase-js]");
    if (existingScript) {
      existingScript.addEventListener("load", resolve, { once: true });
      existingScript.addEventListener("error", () => reject(new Error("Supabase JSを読み込めませんでした")), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    script.async = true;
    script.dataset.supabaseJs = "true";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Supabase JSを読み込めませんでした"));
    document.head.append(script);
  });
}

function renderCloudPanel() {
  if (!cloudPanel) return;

  if (!hasCloudConfig) {
    cloudPanel.innerHTML = `
      <p class="eyebrow">Cloud Sync</p>
      <strong>ローカル保存</strong>
      <span>config.jsにSupabase設定を入れると同期できます</span>
    `;
    return;
  }

  if (!cloudClient) {
    cloudPanel.innerHTML = `
      <p class="eyebrow">Cloud Sync</p>
      <strong>Supabase</strong>
      <span>${escapeHtml(cloudStatus)}</span>
    `;
    return;
  }

  if (!cloudSession) {
    cloudPanel.innerHTML = `
      <p class="eyebrow">Cloud Sync</p>
      <strong>Supabaseログイン</strong>
      <form class="cloud-form">
        <input name="email" required type="email" placeholder="メール" />
        <input name="password" required type="password" minlength="6" placeholder="パスワード" />
        <button class="primary-button" type="submit">ログイン</button>
        <button class="ghost-button" data-cloud-action="signup" type="button">新規登録</button>
      </form>
      <span>${escapeHtml(cloudStatus)}</span>
    `;
    return;
  }

  cloudPanel.innerHTML = `
    <p class="eyebrow">Cloud Sync</p>
    <strong>${escapeHtml(cloudSession.user.email || "ログイン中")}</strong>
    <span>${escapeHtml(cloudStatus)}</span>
    <div class="cloud-actions">
      <button class="ghost-button" data-cloud-action="save" type="button">保存</button>
      <button class="ghost-button" data-cloud-action="load" type="button">読込</button>
      <button class="danger-button" data-cloud-action="signout" type="button">ログアウト</button>
    </div>
  `;
}

async function signInToCloud(email, password) {
  if (!cloudClient) return;
  cloudStatus = "ログイン中...";
  renderCloudPanel();
  const { data, error } = await cloudClient.auth.signInWithPassword({ email, password });
  if (error) {
    cloudStatus = `ログイン失敗: ${error.message}`;
    renderCloudPanel();
    return;
  }
  cloudSession = data.session;
  cloudStatus = "ログインしました";
  renderCloudPanel();
  await loadCloudState();
}

async function signUpToCloud(email, password) {
  if (!cloudClient) return;
  cloudStatus = "登録中...";
  renderCloudPanel();
  const { data, error } = await cloudClient.auth.signUp({ email, password });
  if (error) {
    cloudStatus = `登録失敗: ${error.message}`;
    renderCloudPanel();
    return;
  }
  cloudSession = data.session;
  cloudStatus = data.session ? "登録しました" : "確認メールを開いて登録を完了してください";
  renderCloudPanel();
  if (data.session) await saveCloudStateNow();
}

async function signOutFromCloud() {
  if (!cloudClient) return;
  await cloudClient.auth.signOut();
  cloudSession = null;
  cloudStatus = "ログアウトしました";
  renderCloudPanel();
}

function scheduleCloudSave() {
  if (!cloudClient || !cloudSession) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    saveCloudStateNow();
  }, 900);
}

async function saveCloudStateNow() {
  if (!cloudClient || !cloudSession) return;
  cloudStatus = "保存中...";
  renderCloudPanel();
  const { error } = await cloudClient
    .from("app_snapshots")
    .upsert({
      user_id: cloudSession.user.id,
      data: serializeState(),
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
  cloudStatus = error ? `保存失敗: ${error.message}` : `保存済み ${new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}`;
  renderCloudPanel();
}

async function loadCloudState() {
  if (!cloudClient || !cloudSession) return;
  cloudStatus = "読込中...";
  renderCloudPanel();
  const { data, error } = await cloudClient
    .from("app_snapshots")
    .select("data, updated_at")
    .eq("user_id", cloudSession.user.id)
    .maybeSingle();

  if (error) {
    cloudStatus = `読込失敗: ${error.message}`;
    renderCloudPanel();
    return;
  }

  if (!data?.data) {
    cloudStatus = "クラウド初期化中...";
    renderCloudPanel();
    await saveCloudStateNow();
    return;
  }

  const currentView = state.view;
  const currentMonth = state.selectedMonth;
  isApplyingCloudState = true;
  Object.assign(state, normalizeData(data.data), {
    view: currentView,
    selectedMonth: currentMonth,
  });
  saveState();
  isApplyingCloudState = false;
  cloudStatus = `読込済み ${formatCloudTime(data.updated_at)}`;
  render();
}

function formatCloudTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function render() {
  document.querySelectorAll(".nav-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view);
  });
  viewTitle.textContent = titles[state.view];
  currentMonth.textContent = monthLabel(state.selectedMonth);
  const period = periodRange(state.selectedMonth);
  periodText.textContent = `${formatShortDate(period.start)} - ${formatShortDate(period.end)}`;

  if (state.view === "dashboard") renderDashboard();
  if (state.view === "transactions") renderTransactions();
  if (state.view === "fixed") renderFixed();
  if (state.view === "subscriptions") renderSubscriptions();
  if (state.view === "debts") renderDebts();
  if (state.view === "reports") renderReports();
  renderCloudPanel();
}

function renderDashboard() {
  const summary = monthlySummary(state.selectedMonth);
  const usedRate = summary.income ? Math.min(100, Math.round((summary.outgoing / summary.income) * 100)) : 0;
  const daysLeft = Math.max(0, Math.ceil((periodRange(state.selectedMonth).end - startOfDay(today)) / 86400000));

  appView.innerHTML = `
    <div class="dashboard-grid">
      <section class="hero-panel">
        <div class="balance-row">
          <div>
            <p class="eyebrow">今月度の残り</p>
            <div class="balance ${summary.remaining < 0 ? "negative" : ""}">${yen.format(summary.remaining)}</div>
          </div>
          <div class="tag">締め日まで ${daysLeft} 日</div>
        </div>
        <div>
          <div class="progress-track" aria-label="支出進捗">
            <div class="progress-bar" style="width:${usedRate}%"></div>
          </div>
          <p class="list-meta">収入に対して ${usedRate}% 使用中</p>
        </div>
        <div class="metric-grid">
          ${metric("収入", summary.income, "income")}
          ${metric("支出", summary.expense, "warning")}
          ${metric("固定費", summary.fixed, "")}
          ${metric("サブスク", summary.subscriptionDue, "subscription")}
          ${metric("返済", summary.debtPayment, "debt")}
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <h2>今月の内訳</h2>
          <button class="ghost-button" data-jump="transactions" type="button">入力する</button>
        </div>
        <div class="chart">
          ${categoryChart(summary.categoryTotals)}
        </div>
      </section>
    </div>

    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-header"><h2>最近の記録</h2></div>
        <div class="stack">${recentList(summary.transactions)}</div>
      </section>
      <section class="panel">
        <div class="panel-header"><h2>固定費・サブスク・返済予定</h2></div>
        <div class="stack">
          ${upcomingFixedList()}
          ${subscriptionDueList()}
          ${debtDueList()}
        </div>
      </section>
    </div>
  `;

  appView.querySelector("[data-jump]").addEventListener("click", (event) => {
    state.view = event.target.dataset.jump;
    render();
  });
}

function renderTransactions() {
  appView.innerHTML = `
    <div class="entry-layout">
      <section class="panel">
        <div class="panel-header"><h2>収入・支出を登録</h2></div>
        <div id="formMount"></div>
      </section>
      <section class="panel">
        <div class="panel-header">
          <h2>${monthLabel(state.selectedMonth)}の明細</h2>
          <button class="danger-button" id="clearMonth" type="button">月度データ削除</button>
        </div>
        ${transactionTable(monthlySummary(state.selectedMonth).transactions)}
      </section>
    </div>
  `;
  mountTransactionForm();
  appView.querySelector("#clearMonth").addEventListener("click", () => {
    if (!confirm(`${monthLabel(state.selectedMonth)}の明細を削除します。よろしいですか？`)) return;
    const ids = new Set(monthlySummary(state.selectedMonth).transactions.map((item) => item.id));
    state.transactions = state.transactions.filter((item) => !ids.has(item.id));
    saveState();
    render();
  });
}

function renderFixed() {
  appView.innerHTML = `
    <section class="panel">
      <div class="panel-header"><h2>固定費を追加</h2></div>
      <form class="form-row" id="fixedForm">
        <label>名称<input name="name" required placeholder="例: 電気代" /></label>
        <label>金額<input name="amount" type="number" min="1" required placeholder="8000" /></label>
        <label>支払日<input name="due_day" type="number" min="1" max="31" required value="15" /></label>
        <label>カテゴリ<select name="category_id">${categoryOptions("expense")}</select></label>
        <label>支払元<select name="account_id">${accountOptions()}</select></label>
        <button class="primary-button" type="submit">追加</button>
      </form>
    </section>
    <section class="panel">
      <div class="panel-header"><h2>固定費一覧</h2></div>
      ${fixedTable()}
    </section>
  `;
  appView.querySelector("#fixedForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.recurring.push({
      id: crypto.randomUUID(),
      name: form.get("name").trim(),
      amount: Number(form.get("amount")),
      due_day: Number(form.get("due_day")),
      category_id: form.get("category_id"),
      account_id: form.get("account_id"),
      frequency: "monthly",
      active: true,
    });
    saveState();
    render();
  });
  appView.querySelectorAll("[data-delete-fixed]").forEach((button) => {
    button.addEventListener("click", () => {
      state.recurring = state.recurring.filter((item) => item.id !== button.dataset.deleteFixed);
      saveState();
      render();
    });
  });
}

function renderSubscriptions() {
  const activeSubs = state.subscriptions.filter((item) => item.active);
  const monthlyBurden = activeSubs.reduce((total, item) => total + subscriptionMonthlyAmount(item), 0);
  const dueThisMonth = subscriptionDueTotal(state.selectedMonth);
  const yearlyTotal = activeSubs.reduce((total, item) => total + subscriptionYearlyAmount(item), 0);
  const nextRenewal = activeSubs
    .map((item) => ({ item, date: nextSubscriptionDate(item, today) }))
    .sort((a, b) => a.date - b.date)[0];

  appView.innerHTML = `
    <section class="metric-grid">
      ${metric("月額換算", Math.round(monthlyBurden), "subscription")}
      ${metric(`${monthLabel(state.selectedMonth)}請求`, dueThisMonth, "warning")}
      ${metric("年額換算", yearlyTotal, "")}
      ${metric("契約数", activeSubs.length, "income", false)}
    </section>

    <section class="dashboard-grid">
      <div class="panel">
        <div class="panel-header">
          <h2>サブスクを追加</h2>
          ${nextRenewal ? `<span class="tag">次回 ${escapeHtml(nextRenewal.item.name)} ${formatShortDate(nextRenewal.date)}</span>` : ""}
        </div>
        <form class="form-row subscription-form" id="subscriptionForm">
          <label>名称<input name="name" required placeholder="例: Netflix" /></label>
          <label>金額<input name="amount" type="number" min="1" required placeholder="1490" /></label>
          <label>周期<select name="billing_cycle"><option value="monthly">月払い</option><option value="yearly">年払い</option></select></label>
          <label>更新日<input name="renewal_day" type="number" min="1" max="31" required value="1" /></label>
          <label class="yearly-field">更新月<input name="renewal_month" type="number" min="1" max="12" value="${today.getMonth() + 1}" /></label>
          <label>ジャンル<select name="category">${subscriptionCategoryOptions()}</select></label>
          <label>支払元<select name="account_id">${accountOptions()}</select></label>
          <label class="wide-field">メモ<input name="memo" placeholder="例: 家族共有、解約候補" /></label>
          <button class="primary-button" type="submit">追加</button>
        </form>
      </div>

      <div class="panel">
        <div class="panel-header"><h2>ジャンル別</h2></div>
        <div class="chart">${subscriptionCategoryChart()}</div>
      </div>
    </section>

    <section class="subscription-grid">
      ${activeSubs.map(subscriptionCard).join("") || empty("サブスクは未登録です")}
    </section>

    <section class="panel">
      <div class="panel-header"><h2>一覧</h2></div>
      ${subscriptionTable()}
    </section>
  `;

  appView.querySelector("#subscriptionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.subscriptions.push({
      id: crypto.randomUUID(),
      name: form.get("name").trim(),
      amount: Number(form.get("amount")),
      billing_cycle: form.get("billing_cycle"),
      renewal_day: Number(form.get("renewal_day")),
      renewal_month: Number(form.get("renewal_month")),
      category: form.get("category"),
      account_id: form.get("account_id"),
      memo: form.get("memo").trim(),
      active: true,
    });
    saveState();
    render();
  });

  appView.querySelectorAll("[data-toggle-subscription]").forEach((button) => {
    button.addEventListener("click", () => {
      const subscription = state.subscriptions.find((item) => item.id === button.dataset.toggleSubscription);
      subscription.active = !subscription.active;
      saveState();
      render();
    });
  });

  appView.querySelectorAll("[data-delete-subscription]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!confirm("このサブスクを削除します。よろしいですか？")) return;
      state.subscriptions = state.subscriptions.filter((item) => item.id !== button.dataset.deleteSubscription);
      saveState();
      render();
    });
  });
}

function renderDebts() {
  const activeDebts = state.debts.filter((debt) => debt.active);
  appView.innerHTML = `
    <section class="debt-grid">
      ${activeDebts.map(debtCard).join("") || empty("登録中の借入はありません")}
    </section>
    <section class="panel">
      <div class="panel-header"><h2>借入を追加</h2></div>
      <form class="form-row" id="debtForm">
        <label>名称<input name="name" required placeholder="例: Aカード リボ" /></label>
        <label>種別<select name="kind"><option value="revolving">リボ</option><option value="cashing">キャッシング</option><option value="loan">ローン</option></select></label>
        <label>残高<input name="principal_balance" type="number" min="0" required placeholder="100000" /></label>
        <label>年利%<input name="annual_rate" type="number" min="0" step="0.1" required value="15" /></label>
        <label>毎月返済<input name="monthly_payment" type="number" min="1" required placeholder="10000" /></label>
        <button class="primary-button" type="submit">追加</button>
      </form>
    </section>
    <section class="panel">
      <div class="panel-header"><h2>借入一覧</h2></div>
      ${debtTable(activeDebts)}
    </section>
  `;
  appView.querySelector("#debtForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.debts.push({
      id: crypto.randomUUID(),
      name: form.get("name").trim(),
      kind: form.get("kind"),
      principal_balance: Number(form.get("principal_balance")),
      annual_rate: Number(form.get("annual_rate")),
      monthly_payment: Number(form.get("monthly_payment")),
      payment_day: 27,
      active: true,
    });
    saveState();
    render();
  });
  appView.querySelectorAll("[data-pay-debt]").forEach((button) => {
    button.addEventListener("click", () => {
      const debt = state.debts.find((item) => item.id === button.dataset.payDebt);
      const payment = Math.min(debt.principal_balance, debt.monthly_payment);
      debt.principal_balance -= payment;
      state.transactions.push({
        id: crypto.randomUUID(),
        type: "debt_payment",
        amount: payment,
        occurred_on: iso(today),
        category_id: "debt",
        account_id: "bank",
        note: `${debt.name} 返済`,
      });
      saveState();
      render();
    });
  });
}

function renderReports() {
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(state.selectedMonth, -5 + index));
  appView.innerHTML = `
    <section class="report-grid">
      <div class="panel">
        <div class="panel-header"><h2>月度別の残り</h2></div>
        <div class="chart">
          ${months.map((month) => {
            const summary = monthlySummary(month);
            const max = Math.max(1, ...months.map((m) => Math.abs(monthlySummary(m).remaining)));
            return chartRow(monthLabel(month).replace("度", ""), Math.abs(summary.remaining), max, summary.remaining < 0 ? "var(--red)" : "var(--green)", yen.format(summary.remaining));
          }).join("")}
        </div>
      </div>
      <div class="panel">
        <div class="panel-header"><h2>借入残高</h2></div>
        <div class="metric-grid">
          ${metric("総残高", state.debts.reduce((sum, debt) => sum + debt.principal_balance, 0), "debt")}
          ${metric("月返済", state.debts.reduce((sum, debt) => sum + debt.monthly_payment, 0), "")}
          ${metric("推定月利息", state.debts.reduce((sum, debt) => sum + Math.round(debt.principal_balance * debt.annual_rate / 100 / 12), 0), "warning")}
          ${metric("件数", state.debts.filter((debt) => debt.active).length, "income", false)}
        </div>
      </div>
    </section>
    <section class="panel">
      <div class="panel-header"><h2>カテゴリ別支出</h2></div>
      <div class="chart">${categoryChart(monthlySummary(state.selectedMonth).categoryTotals)}</div>
    </section>
  `;
}

function mountTransactionForm() {
  const template = document.querySelector("#transactionFormTemplate");
  const clone = template.content.cloneNode(true);
  const form = clone.querySelector("form");
  form.elements.date.value = iso(today);
  form.elements.category.innerHTML = categoryOptions();
  form.elements.account.innerHTML = accountOptions();
  form.elements.type.forEach((input) => input.addEventListener("change", () => {
    const type = form.elements.type.value;
    form.elements.category.innerHTML = categoryOptions(type === "income" ? "income" : "expense");
    if (type === "debt_payment") form.elements.category.value = "debt";
  }));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(form);
    state.transactions.push({
      id: crypto.randomUUID(),
      type: data.get("type"),
      amount: Number(data.get("amount")),
      occurred_on: data.get("date"),
      category_id: data.get("category"),
      account_id: data.get("account"),
      note: data.get("note").trim(),
    });
    saveState();
    render();
  });
  appView.querySelector("#formMount").append(clone);
}

function monthlySummary(month) {
  const range = periodRange(month);
  const transactions = state.transactions
    .filter((item) => inRange(parseDate(item.occurred_on), range.start, range.end))
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  const income = sum(transactions.filter((item) => item.type === "income"));
  const expense = sum(transactions.filter((item) => item.type !== "income"));
  const debtPayment = sum(transactions.filter((item) => item.type === "debt_payment"));
  const fixed = state.recurring.filter((item) => item.active).reduce((total, item) => total + item.amount, 0);
  const subscriptionDue = subscriptionDueTotal(month);
  const outgoing = expense + fixed + subscriptionDue;
  const categoryTotals = transactions
    .filter((item) => item.type !== "income")
    .reduce((totals, item) => {
      const category = categoryName(item.category_id);
      totals[category] = (totals[category] || 0) + item.amount;
      return totals;
    }, {});
  state.recurring.filter((item) => item.active).forEach((item) => {
    const category = categoryName(item.category_id);
    categoryTotals[category] = (categoryTotals[category] || 0) + item.amount;
  });
  if (subscriptionDue) {
    categoryTotals["サブスク"] = (categoryTotals["サブスク"] || 0) + subscriptionDue;
  }
  return { income, expense, fixed, subscriptionDue, debtPayment, outgoing, remaining: income - outgoing, transactions, categoryTotals };
}

function metric(label, value, tone = "", currency = true) {
  return `<div class="metric ${tone}"><p>${label}</p><strong>${currency ? yen.format(value) : value}</strong></div>`;
}

function categoryChart(totals) {
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return empty("この月度の支出はまだありません");
  const max = Math.max(...entries.map(([, value]) => value));
  return entries.map(([label, value]) => chartRow(label, value, max, colorForCategory(label))).join("");
}

function chartRow(label, value, max, color = "var(--blue)", display = yen.format(value)) {
  const width = Math.max(4, Math.round((value / max) * 100));
  return `
    <div class="chart-row">
      <span>${label}</span>
      <div class="bar-track"><div class="bar" style="width:${width}%;background:${color}"></div></div>
      <span class="amount">${display}</span>
    </div>
  `;
}

function recentList(transactions) {
  if (!transactions.length) return empty("まだ明細がありません");
  return transactions.slice(0, 6).map((item) => `
    <div class="list-item">
      <div>
        <strong>${escapeHtml(item.note || categoryName(item.category_id))}</strong>
        <p class="list-meta">${formatShortDate(parseDate(item.occurred_on))} / ${categoryName(item.category_id)} / ${accountName(item.account_id)}</p>
      </div>
      <span class="amount ${item.type}">${item.type === "income" ? "+" : "-"}${yen.format(item.amount)}</span>
    </div>
  `).join("");
}

function upcomingFixedList() {
  const items = state.recurring.filter((item) => item.active).slice(0, 4);
  if (!items.length) return empty("固定費は未登録です");
  return items.map((item) => `
    <div class="list-item">
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <p class="list-meta">毎月${item.due_day}日 / ${categoryName(item.category_id)}</p>
      </div>
      <span class="amount expense">${yen.format(item.amount)}</span>
    </div>
  `).join("");
}

function debtDueList() {
  const total = state.debts.filter((debt) => debt.active).reduce((sum, debt) => sum + debt.monthly_payment, 0);
  if (!total) return "";
  return `
    <div class="list-item">
      <div>
        <strong>今月の返済予定</strong>
        <p class="list-meta">リボ・キャッシング合計</p>
      </div>
      <span class="amount debt_payment">${yen.format(total)}</span>
    </div>
  `;
}

function subscriptionDueList() {
  const due = subscriptionsDueInMonth(state.selectedMonth);
  if (!due.length) return "";
  return due.slice(0, 4).map((item) => `
    <div class="list-item">
      <div>
        <strong>${escapeHtml(item.name)}</strong>
        <p class="list-meta">${subscriptionCycleLabel(item)} / ${formatShortDate(subscriptionDateInMonth(item, state.selectedMonth))} / ${accountName(item.account_id)}</p>
      </div>
      <span class="amount expense">${yen.format(item.amount)}</span>
    </div>
  `).join("");
}

function transactionTable(transactions) {
  if (!transactions.length) return empty("この月度の明細はありません");
  return `
    <table class="table">
      <thead><tr><th>日付</th><th>内容</th><th>カテゴリ</th><th>支払元</th><th>金額</th></tr></thead>
      <tbody>
        ${transactions.map((item) => `
          <tr>
            <td>${formatShortDate(parseDate(item.occurred_on))}</td>
            <td>${escapeHtml(item.note || "-")}</td>
            <td>${categoryName(item.category_id)}</td>
            <td>${accountName(item.account_id)}</td>
            <td><span class="amount ${item.type}">${item.type === "income" ? "+" : "-"}${yen.format(item.amount)}</span></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function fixedTable() {
  if (!state.recurring.length) return empty("固定費は未登録です");
  return `
    <table class="table">
      <thead><tr><th>名称</th><th>支払日</th><th>カテゴリ</th><th>支払元</th><th>金額</th><th></th></tr></thead>
      <tbody>
        ${state.recurring.map((item) => `
          <tr>
            <td>${escapeHtml(item.name)}</td>
            <td>毎月${item.due_day}日</td>
            <td>${categoryName(item.category_id)}</td>
            <td>${accountName(item.account_id)}</td>
            <td><span class="amount expense">${yen.format(item.amount)}</span></td>
            <td><button class="danger-button" data-delete-fixed="${item.id}" type="button">削除</button></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function debtCard(debt) {
  const monthlyInterest = Math.round(debt.principal_balance * debt.annual_rate / 100 / 12);
  const monthsLeft = debt.monthly_payment > monthlyInterest
    ? Math.ceil(debt.principal_balance / (debt.monthly_payment - monthlyInterest))
    : null;
  return `
    <article class="debt-card">
      <span class="tag">${debt.kind === "cashing" ? "キャッシング" : debt.kind === "loan" ? "ローン" : "リボ"}</span>
      <h3>${escapeHtml(debt.name)}</h3>
      <strong>${yen.format(debt.principal_balance)}</strong>
      <p class="list-meta">毎月 ${yen.format(debt.monthly_payment)} / 年利 ${debt.annual_rate}% / 月利息目安 ${yen.format(monthlyInterest)}</p>
      <p class="list-meta">完済目安 ${monthsLeft ? `${monthsLeft}か月` : "返済額の見直しが必要"}</p>
      <button class="primary-button" data-pay-debt="${debt.id}" type="button">今月分を返済記録</button>
    </article>
  `;
}

function debtTable(debts) {
  if (!debts.length) return empty("登録中の借入はありません");
  return `
    <table class="table">
      <thead><tr><th>名称</th><th>種別</th><th>年利</th><th>月返済</th><th>残高</th></tr></thead>
      <tbody>
        ${debts.map((debt) => `
          <tr>
            <td>${escapeHtml(debt.name)}</td>
            <td>${debt.kind}</td>
            <td>${debt.annual_rate}%</td>
            <td>${yen.format(debt.monthly_payment)}</td>
            <td><span class="amount debt_payment">${yen.format(debt.principal_balance)}</span></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function subscriptionCard(item) {
  const nextDate = nextSubscriptionDate(item, today);
  const days = Math.max(0, Math.ceil((nextDate - startOfDay(today)) / 86400000));
  return `
    <article class="subscription-card ${days <= 7 ? "soon" : ""}">
      <div class="panel-header">
        <span class="tag">${escapeHtml(item.category)}</span>
        <button class="ghost-button" data-toggle-subscription="${item.id}" type="button">一時停止</button>
      </div>
      <h3>${escapeHtml(item.name)}</h3>
      <strong>${yen.format(item.amount)}</strong>
      <p class="list-meta">${subscriptionCycleLabel(item)} / 次回 ${formatShortDate(nextDate)} / あと${days}日</p>
      <p class="list-meta">${escapeHtml(item.memo || accountName(item.account_id))}</p>
    </article>
  `;
}

function subscriptionTable() {
  if (!state.subscriptions.length) return empty("サブスクは未登録です");
  return `
    <table class="table">
      <thead><tr><th>名称</th><th>周期</th><th>更新</th><th>ジャンル</th><th>支払元</th><th>月額換算</th><th></th></tr></thead>
      <tbody>
        ${state.subscriptions.map((item) => `
          <tr class="${item.active ? "" : "inactive-row"}">
            <td>
              ${escapeHtml(item.name)}
              <small>${item.active ? "" : "停止中"}</small>
            </td>
            <td>${subscriptionCycleLabel(item)}</td>
            <td>${formatShortDate(nextSubscriptionDate(item, today))}</td>
            <td>${escapeHtml(item.category)}</td>
            <td>${accountName(item.account_id)}</td>
            <td><span class="amount expense">${yen.format(Math.round(subscriptionMonthlyAmount(item)))}</span></td>
            <td>
              <button class="ghost-button" data-toggle-subscription="${item.id}" type="button">${item.active ? "停止" : "再開"}</button>
              <button class="danger-button" data-delete-subscription="${item.id}" type="button">削除</button>
            </td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
}

function subscriptionCategoryChart() {
  const totals = state.subscriptions
    .filter((item) => item.active)
    .reduce((result, item) => {
      result[item.category] = (result[item.category] || 0) + subscriptionMonthlyAmount(item);
      return result;
    }, {});
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return empty("サブスクは未登録です");
  const max = Math.max(...entries.map(([, value]) => value));
  return entries.map(([label, value]) => chartRow(label, value, max, "var(--blue)", yen.format(Math.round(value)))).join("");
}

function subscriptionCategoryOptions() {
  return ["動画", "音楽", "クラウド", "AI", "ソフト", "ニュース", "学習", "その他"]
    .map((value) => `<option value="${value}">${value}</option>`)
    .join("");
}

function categoryOptions(type) {
  return state.categories
    .filter((category) => !type || category.type === type)
    .map((category) => `<option value="${category.id}">${category.name}</option>`)
    .join("");
}

function accountOptions() {
  return state.accounts.map((account) => `<option value="${account.id}">${account.name}</option>`).join("");
}

function categoryName(id) {
  return state.categories.find((category) => category.id === id)?.name || "未分類";
}

function accountName(id) {
  return state.accounts.find((account) => account.id === id)?.name || "未設定";
}

function colorForCategory(name) {
  return state.categories.find((category) => category.name === name)?.color || "var(--blue)";
}

function subscriptionDueTotal(month) {
  return subscriptionsDueInMonth(month).reduce((total, item) => total + item.amount, 0);
}

function subscriptionsDueInMonth(month) {
  const range = periodRange(month);
  return state.subscriptions
    .filter((item) => item.active)
    .filter((item) => inRange(subscriptionDateInMonth(item, month), range.start, range.end))
    .sort((a, b) => subscriptionDateInMonth(a, month) - subscriptionDateInMonth(b, month));
}

function subscriptionDateInMonth(item, month) {
  const range = periodRange(month);
  const startCandidate = subscriptionDateForYearMonth(item, range.start.getFullYear(), range.start.getMonth());
  if (inRange(startCandidate, range.start, range.end)) return startCandidate;
  return subscriptionDateForYearMonth(item, range.end.getFullYear(), range.end.getMonth());
}

function subscriptionDateForYearMonth(item, year, zeroBasedMonth) {
  const month = item.billing_cycle === "yearly" ? Number(item.renewal_month || 1) - 1 : zeroBasedMonth;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(Number(item.renewal_day || 1), lastDay));
}

function nextSubscriptionDate(item, fromDate) {
  const from = startOfDay(fromDate);
  if (item.billing_cycle === "yearly") {
    const current = subscriptionDateForYearMonth(item, from.getFullYear(), Number(item.renewal_month || 1) - 1);
    return current >= from ? current : subscriptionDateForYearMonth(item, from.getFullYear() + 1, Number(item.renewal_month || 1) - 1);
  }
  const current = subscriptionDateForYearMonth(item, from.getFullYear(), from.getMonth());
  return current >= from ? current : subscriptionDateForYearMonth(item, from.getFullYear(), from.getMonth() + 1);
}

function subscriptionMonthlyAmount(item) {
  return item.billing_cycle === "yearly" ? item.amount / 12 : item.amount;
}

function subscriptionYearlyAmount(item) {
  return item.billing_cycle === "yearly" ? item.amount : item.amount * 12;
}

function subscriptionCycleLabel(item) {
  return item.billing_cycle === "yearly" ? `年払い ${Number(item.renewal_month || 1)}月` : "月払い";
}

function sum(items) {
  return items.reduce((total, item) => total + Number(item.amount || 0), 0);
}

function empty(message) {
  return `<p class="empty">${message}</p>`;
}

function settlementMonth(date) {
  const base = new Date(date);
  const month = base.getDate() <= 15 ? base.getMonth() : base.getMonth() + 1;
  return new Date(base.getFullYear(), month, 1);
}

function periodRange(monthDate) {
  const month = new Date(monthDate);
  const start = new Date(month.getFullYear(), month.getMonth() - 1, 16);
  const end = new Date(month.getFullYear(), month.getMonth(), 15);
  return { start: startOfDay(start), end: startOfDay(end) };
}

function shiftMonth(date, amount) {
  const base = new Date(date);
  return new Date(base.getFullYear(), base.getMonth() + amount, 1);
}

function inRange(date, start, end) {
  const day = startOfDay(date);
  return day >= start && day <= end;
}

function parseDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function iso(date) {
  const day = startOfDay(date);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function monthLabel(date) {
  return `${date.getFullYear()}年${date.getMonth() + 1}月度`;
}

function formatShortDate(date) {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
