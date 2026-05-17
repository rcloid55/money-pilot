# Money Pilot

15日締めで収支、固定費、リボ払い、キャッシングを管理する個人用Webアプリの試作です。

## 開き方

このフォルダで静的サーバーを起動してブラウザで開きます。

```powershell
python -m http.server 4173 --bind 127.0.0.1
```

Codex 環境では bundled Python を使ってサーバーを起動済みです。

```text
http://localhost:4173/index.html
```

## 今できること

- 15日締めの月度表示
- 収入、支出、返済の登録
- 月度別の収支集計
- 固定費の追加と削除
- サブスクの月払い、年払い、次回更新日の管理
- リボ払い、キャッシング、ローン残高の管理
- 借入の毎月返済を明細へ記録
- カテゴリ別支出と月度別レポート

データは現在ブラウザの `localStorage` に保存されます。

## Supabase

GitHub Pagesで公開し、Supabaseにデータを同期できます。

### 1. Supabaseに同期テーブルを作る

SupabaseのSQL Editorで `supabase/app_snapshots.sql` を実行します。

このMVPでは、アプリ全体の状態を `app_snapshots.data` にJSONとして保存します。
ユーザーごとに1行だけ持つので、今のUIを壊さずスマホとPCで同期できます。

### 2. config.jsを設定する

`config.js` にSupabaseのProject URLとAnon keyを入れます。

```js
window.MONEY_PILOT_CONFIG = {
  supabaseUrl: "https://xxxxxxxx.supabase.co",
  supabaseAnonKey: "sb_publishable_xxxxxxxx",
};
```

Anon keyはブラウザ公開前提のキーです。`service_role` keyは絶対に入れないでください。

### 3. Auth設定

Supabase DashboardのAuthenticationで、GitHub PagesのURLをSite URLまたはRedirect URLに追加します。

```text
https://ユーザー名.github.io/リポジトリ名/
```

メール確認をONにしている場合は、登録後に確認メールを開いてからログインします。

### 4. GitHub Pages

GitHubにこのフォルダをpushして、Repository SettingsからPagesを有効にします。

おすすめ設定:

- Source: Deploy from a branch
- Branch: `main`
- Folder: `/root`

公開URLをスマホで開けば、同じSupabaseアカウントで同期できます。

## 正規化スキーマ案

将来的に集計や検索を強くしたい場合の初期スキーマ案は `supabase/schema.sql` にあります。

主なテーブル:

- `accounts`
- `categories`
- `transactions`
- `recurring_items`
- `debts`
- `debt_events`

全テーブルで RLS を有効化し、`auth.uid()` と `user_id` が一致する行だけ操作できる方針です。
