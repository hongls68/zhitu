package com.zhitu.cane;

import android.content.Context;
import android.content.SharedPreferences;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * 本地账号：注册、登录、会话、退出。
 *
 * 存在 SharedPreferences("zhitu_auth") 里，密码不存明文，
 * 存的是「随机盐 + 3000 轮 SHA-256」。没有后端，所以账号只在这台手机上，
 * 卸载重装 / 清应用数据就没了 —— 和网页端保持一致的做法。
 */
final class AuthStore {

    private static final String PREF = "zhitu_auth";
    private static final String K_SESSION = "session";
    private static final String K_SEEDED = "seeded";

    /** 派生轮数，和网页端 auth.js 的 ITER 保持一致 */
    private static final int ITER = 3000;

    /** 勾了「保持登录」= 永不过期（exp 存 0）。盲人用户每次重输密码成本太高 */
    static final long SESSION_FOREVER = 0L;

    /** 没勾记住时：只活在进程内存里，App 被杀掉就要重新登录 */
    private static String memAccount = null;
    private static long memExp = 0;

    private AuthStore() {
    }

    /* ---------------- 结果对象 ---------------- */

    static final class Res {
        final boolean ok;
        final String field;   // acc / pwd / pwd2 / cap / msg
        final String msg;
        final String account;

        private Res(boolean ok, String field, String msg, String account) {
            this.ok = ok;
            this.field = field;
            this.msg = msg;
            this.account = account;
        }

        static Res ok(String account) {
            return new Res(true, null, null, account);
        }

        static Res err(String field, String msg) {
            return new Res(false, field, msg, null);
        }
    }

    /* ---------------- 基础 ---------------- */

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    private static String key(String account) {
        return "u_" + norm(account);
    }

    static String norm(String u) {
        return u == null ? "" : u.trim().toLowerCase();
    }

    static String sha256(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(64);
            for (byte x : d) sb.append(String.format("%02x", x & 0xff));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** 盐 + 3000 轮；和网页端 derive() 同一套写法 */
    static String hash(String pwd, String salt) {
        String h = sha256(salt + "\u0001" + pwd);
        for (int i = 0; i < ITER; i++) h = sha256(h + "\u0001" + salt);
        return h;
    }

    private static String newSalt() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder(32);
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    /* ---------------- 规则校验（与网页端一致） ---------------- */

    static String checkAccount(String u) {
        String s = u == null ? "" : u.trim();
        if (s.isEmpty()) return "请输入账号";
        if (s.length() < 3) return "账号至少 3 位";
        if (s.length() > 20) return "账号最多 20 位";
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            boolean ok = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
                    || (ch >= '0' && ch <= '9') || ch == '_'
                    || (ch >= 0x4e00 && ch <= 0x9fa5);
            if (!ok) return "只能用字母、数字、下划线或中文";
        }
        return "";
    }

    static String checkPassword(String p) {
        String s = p == null ? "" : p;
        if (s.isEmpty()) return "请输入密码";
        if (s.length() < 8) return "密码至少 8 位";
        if (s.length() > 32) return "密码最多 32 位";
        boolean letter = false, digit = false, space = false;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) letter = true;
            if (ch >= '0' && ch <= '9') digit = true;
            if (Character.isWhitespace(ch)) space = true;
        }
        if (space) return "密码不能有空格";
        if (!letter || !digit) return "密码要同时包含字母和数字";
        return "";
    }

    /** 0 弱 / 1 中 / 2 强，给注册时的提示条用 */
    static int strength(String p) {
        String s = p == null ? "" : p;
        int n = 0;
        if (s.length() >= 8) n++;
        if (s.length() >= 12) n++;
        boolean up = false, low = false, dig = false, sym = false;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= 'A' && ch <= 'Z') up = true;
            else if (ch >= 'a' && ch <= 'z') low = true;
            else if (ch >= '0' && ch <= '9') dig = true;
            else sym = true;
        }
        if (up && low) n++;
        if (dig && sym) n++;
        return n >= 4 ? 2 : (n >= 2 ? 1 : 0);
    }

    /* ---------------- 失败锁定 ---------------- */

    private static long lockLeft(Context c, String account) {
        SharedPreferences p = sp(c);
        long until = p.getLong("until_" + norm(account), 0);
        long left = until - System.currentTimeMillis();
        return left > 0 ? left : 0;
    }

    private static int bumpFail(Context c, String account) {
        SharedPreferences p = sp(c);
        String k = "fail_" + norm(account);
        int n = p.getInt(k, 0) + 1;
        if (n >= 5) {
            p.edit().putInt(k, 0).putLong("until_" + norm(account),
                    System.currentTimeMillis() + 60000).apply();
            return 0;
        }
        p.edit().putInt(k, n).apply();
        return 5 - n;
    }

    private static void clearFail(Context c, String account) {
        sp(c).edit().remove("fail_" + norm(account))
                .remove("until_" + norm(account)).apply();
    }

    /* ---------------- 注册 / 登录 ---------------- */

    static void seedDemo(Context c) {
        SharedPreferences p = sp(c);
        if (p.getBoolean(K_SEEDED, false)) return;
        String salt = newSalt();
        p.edit()
                .putString("u_demo", salt + "|" + hash("Zhitu2026", salt) + "|" + System.currentTimeMillis())
                .putBoolean(K_SEEDED, true)
                .apply();
    }

    static boolean exists(Context c, String account) {
        return sp(c).contains(key(account));
    }

    static Res register(Context c, String account, String p1, String p2, String cap, String expect) {
        String e = checkAccount(account);
        if (!e.isEmpty()) return Res.err("acc", e);
        e = checkPassword(p1);
        if (!e.isEmpty()) return Res.err("pwd", e);
        if (p2 == null || p2.isEmpty()) return Res.err("pwd2", "请再输入一次密码");
        if (!p1.equals(p2)) return Res.err("pwd2", "两次输入的密码不一样");
        e = checkCap(cap, expect);
        if (!e.isEmpty()) return Res.err("cap", e);
        if (exists(c, account)) return Res.err("acc", "这个账号已经被注册了");

        String salt = newSalt();
        String u = account.trim();
        sp(c).edit().putString(key(u),
                salt + "|" + hash(p1, salt) + "|" + System.currentTimeMillis()).apply();
        return Res.ok(u);
    }

    static Res login(Context c, String account, String pwd, String cap, String expect) {
        String e = checkAccount(account);
        if (!e.isEmpty()) return Res.err("acc", e);
        if (pwd == null || pwd.isEmpty()) return Res.err("pwd", "请输入密码");
        e = checkCap(cap, expect);
        if (!e.isEmpty()) return Res.err("cap", e);

        long left = lockLeft(c, account);
        if (left > 0) {
            return Res.err("msg", "密码错太多次，请 " + (left / 1000 + 1) + " 秒后再试");
        }
        String raw = sp(c).getString(key(account), null);
        if (raw == null) return Res.err("acc", "账号不存在，先注册一个");

        String[] parts = raw.split("\\|");
        if (parts.length < 2) return Res.err("acc", "这个账号的数据坏了，请重新注册");
        if (!hash(pwd, parts[0]).equals(parts[1])) {
            int remain = bumpFail(c, account);
            if (remain <= 0) return Res.err("msg", "密码错误次数过多，已锁定 60 秒");
            return Res.err("pwd", "密码不对，还可以试 " + remain + " 次");
        }

        clearFail(c, account);
        return Res.ok(account.trim());
    }

    private static String checkCap(String input, String expect) {
        String v = input == null ? "" : input.trim().toUpperCase();
        if (v.isEmpty()) return "请输入验证码";
        if (v.length() != 4) return "验证码是 4 位";
        if (expect == null || !v.equals(expect.toUpperCase())) return "验证码不对，已换一张";
        return "";
    }

    /* ---------------- 会话 ---------------- */

    static void saveSession(Context c, String account, boolean remember) {
        long exp = remember ? SESSION_FOREVER : System.currentTimeMillis() + 24L * 3600 * 1000;
        if (remember) {
            sp(c).edit().putString(K_SESSION, account + "|" + exp).apply();
            memAccount = null;
        } else {
            memAccount = account;
            memExp = exp;
            sp(c).edit().remove(K_SESSION).apply();
        }
    }

    /** 当前登录账号；没登录或已过期返回 null */
    static String sessionAccount(Context c) {
        long now = System.currentTimeMillis();
        if (memAccount != null) {
            if (memExp > now) return memAccount;
            memAccount = null;
            return null;
        }
        String raw = sp(c).getString(K_SESSION, null);
        if (raw == null) return null;
        String[] p = raw.split("\\|");
        if (p.length < 2) {
            sp(c).edit().remove(K_SESSION).apply();
            return null;
        }
        long exp;
        try {
            exp = Long.parseLong(p[1]);
        } catch (Exception e) {
            sp(c).edit().remove(K_SESSION).apply();
            return null;
        }
        if (exp > 0 && exp <= now) {
            sp(c).edit().remove(K_SESSION).apply();
            return null;
        }
        /* 旧版本写的 7 天会话，仍在有效期内就顺手升级为永久 */
        if (exp > 0) {
            sp(c).edit().putString(K_SESSION, p[0] + "|" + SESSION_FOREVER).apply();
        }
        return p[0];
    }

    static void logout(Context c) {
        memAccount = null;
        memExp = 0;
        try {
            sp(c).edit().remove(K_SESSION).apply();
        } catch (Throwable ignore) {
        }
    }
}
