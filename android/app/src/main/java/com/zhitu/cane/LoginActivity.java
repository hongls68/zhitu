package com.zhitu.cane;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.InputType;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 登录 / 注册页。
 *
 * 这里是整个 App 的入口：有有效会话就直接进主界面，没有才停在这儿。
 * 账号规则、密码强度、验证码、连错锁定，全部和网页端 login.html 对齐。
 */
public class LoginActivity extends Activity {

    private static final int C_TX3 = 0xFF6E6960;
    private static final int C_AMBER = 0xFFB4562E;

    private EditText etAccount, etPwd, etPwd2, etCap;
    private TextView errAcc, errPwd, errCap, tvErr, tvStrength, hintPwd2;
    private TextView lblPwd2, btnEye, btnSubmit, tvSwitch, tvTitle, tvSub;
    private TextView segLogin, segReg, btnNewCap, btnSpeakCap;
    private CheckBox cbRemember;
    private CaptchaView capView;

    private final Speaker spk = new Speaker();
    private boolean regMode = false;
    private boolean busy = false;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            AuthStore.seedDemo(this);

            // 已经登录过就直接进去，不再让用户看一遍登录页
            if (AuthStore.sessionAccount(this) != null) {
                gotoMain();
                return;
            }

            setContentView(R.layout.activity_login);
            spk.init(this);

            bind();
            wire();
            setMode(false);
        } catch (Throwable e) {
            CrashLog.save(this, "LoginActivity.onCreate", e);
            Toast.makeText(this, "登录页加载失败：" + e.getClass().getSimpleName(), Toast.LENGTH_LONG).show();
            finish();
        }
    }

    private void bind() {
        etAccount = findViewById(R.id.etAccount);
        etPwd = findViewById(R.id.etPwd);
        etPwd2 = findViewById(R.id.etPwd2);
        etCap = findViewById(R.id.etCap);

        errAcc = findViewById(R.id.errAcc);
        errPwd = findViewById(R.id.errPwd);
        errCap = findViewById(R.id.errCap);
        tvErr = findViewById(R.id.tvErr);
        tvStrength = findViewById(R.id.tvStrength);
        hintPwd2 = findViewById(R.id.hintPwd2);

        lblPwd2 = findViewById(R.id.lblPwd2);
        btnEye = findViewById(R.id.btnEye);
        btnSubmit = findViewById(R.id.btnSubmit);
        tvSwitch = findViewById(R.id.tvSwitch);
        tvTitle = findViewById(R.id.tvTitle);
        tvSub = findViewById(R.id.tvSub);
        segLogin = findViewById(R.id.segLogin);
        segReg = findViewById(R.id.segReg);
        btnNewCap = findViewById(R.id.btnNewCap);
        btnSpeakCap = findViewById(R.id.btnSpeakCap);
        cbRemember = findViewById(R.id.cbRemember);
        capView = findViewById(R.id.capView);
    }

    private void wire() {
        segLogin.setOnClickListener(v -> setMode(false));
        segReg.setOnClickListener(v -> setMode(true));
        tvSwitch.setOnClickListener(v -> setMode(!regMode));

        if (capView != null) {
            capView.setOnClickListener(v -> {
                capView.newCode();
                clearErr(errCap, etCap);
                spk.buzz(10);
            });
        }
        btnNewCap.setOnClickListener(v -> {
            capView.newCode();
            clearErr(errCap, etCap);
            spk.buzz(10);
        });
        btnSpeakCap.setOnClickListener(v -> {
            String c = capView.code();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < c.length(); i++) sb.append(c.charAt(i)).append(' ');
            spk.say("验证码是 " + sb.toString().trim());
            Toast.makeText(this, "验证码：" + c, Toast.LENGTH_SHORT).show();
        });

        btnEye.setOnClickListener(v -> {
            boolean showing = etPwd.getInputType() == (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
            if (showing) {
                etPwd.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
                btnEye.setText("显示");
                btnEye.setContentDescription("显示密码");
            } else {
                etPwd.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
                btnEye.setText("隐藏");
                btnEye.setContentDescription("隐藏密码");
            }
            etPwd.setSelection(etPwd.getText().length());
        });

        etPwd2.setOnEditorActionListener((v, actionId, ev) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                etCap.requestFocus();
                return true;
            }
            return false;
        });
        etCap.setOnEditorActionListener((v, actionId, ev) -> {
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                submit();
                return true;
            }
            return false;
        });
        etCap.addTextChangedListener(new SimpleWatcher(() -> clearErr(errCap, etCap)));
        etAccount.addTextChangedListener(new SimpleWatcher(() -> {
            if (errAcc.getVisibility() == View.VISIBLE) clearErr(errAcc, etAccount);
        }));
        etPwd.addTextChangedListener(new SimpleWatcher(() -> {
            if (regMode) {
                int s = AuthStore.strength(etPwd.getText().toString());
                tvStrength.setText("强度：" + (s >= 2 ? "强" : (s >= 1 ? "中" : "弱")));
                tvStrength.setTextColor(s >= 2 ? 0xFF2C7452 : (s >= 1 ? 0xFF8A5D10 : 0xFFAF372B));
            }
            if (errPwd.getVisibility() == View.VISIBLE && etPwd.length() > 0) clearErr(errPwd, etPwd);
            matchHint();
        }));
        etPwd2.addTextChangedListener(new SimpleWatcher(this::matchHint));

        btnSubmit.setOnClickListener(v -> submit());
    }

    /** 两次密码是否一致，边输边提示 */
    private void matchHint() {
        if (!regMode) {
            hintPwd2.setVisibility(View.GONE);
            return;
        }
        String a = etPwd.getText().toString();
        String b = etPwd2.getText().toString();
        if (b.isEmpty()) {
            hintPwd2.setVisibility(View.GONE);
            return;
        }
        hintPwd2.setVisibility(View.VISIBLE);
        if (a.equals(b)) {
            hintPwd2.setText("两次输入一致");
            hintPwd2.setTextColor(0xFF2C7452);
        } else {
            hintPwd2.setText("两次输入还不一样");
            hintPwd2.setTextColor(C_TX3);
        }
    }

    private void setMode(boolean reg) {
        regMode = reg;

        lblPwd2.setVisibility(reg ? View.VISIBLE : View.GONE);
        etPwd2.setVisibility(reg ? View.VISIBLE : View.GONE);
        tvStrength.setVisibility(reg ? View.VISIBLE : View.GONE);
        hintPwd2.setVisibility(View.GONE);
        cbRemember.setVisibility(reg ? View.GONE : View.VISIBLE);

        tvTitle.setText(reg ? "注册" : "登录");
        tvSub.setText(reg ? "注册一个账号，之后用它登录用户端和家属端"
                : "登录后同步设备状态和家人的提醒");
        btnSubmit.setText(reg ? "注册并登录" : "登 录");
        etPwd.setHint(reg ? "8–32 位，需含字母和数字" : "输入密码");

        paintSeg(true, !reg);
        paintSeg(false, reg);

        tvSwitch.setText(actionText(reg));
        tvSwitch.setContentDescription(reg ? "已有账号，去登录" : "还没有账号，立即注册");

        clearAllErr();
        capView.newCode();
        if (reg) tvStrength.setText("强度：弱");
        firstEmpty().requestFocus();
    }

    private CharSequence actionText(boolean reg) {
        String head = reg ? "已有账号？" : "还没有账号？";
        String tail = reg ? "去登录" : "立即注册";
        SpannableString s = new SpannableString(head + tail);
        int st = head.length();
        s.setSpan(new ForegroundColorSpan(C_AMBER), st, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        s.setSpan(new StyleSpan(Typeface.BOLD), st, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return s;
    }

    private void paintSeg(boolean login, boolean on) {
        TextView t = login ? segLogin : segReg;
        t.setBackgroundResource(on ? R.drawable.bg_seg_on : 0);
        t.setTextColor(on ? 0xFF14130F : C_TX3);
        t.setTypeface(null, on ? Typeface.BOLD : Typeface.NORMAL);
        t.setContentDescription((login ? "登录" : "注册") + (on ? "，已选中" : "，点按切换"));
    }

    private View firstEmpty() {
        if (etAccount.getText().toString().trim().isEmpty()) return etAccount;
        if (etPwd.getText().toString().isEmpty()) return etPwd;
        if (regMode && etPwd2.getText().toString().isEmpty()) return etPwd2;
        return etCap;
    }

    /* ---------------- 错误显示 ---------------- */

    private void showErr(TextView tv, EditText input, String msg) {
        if (tv == null) return;
        if (msg == null || msg.isEmpty()) {
            tv.setVisibility(View.GONE);
            if (input != null) input.setContentDescription(input.getHint() + "");
            return;
        }
        tv.setText(msg);
        tv.setVisibility(View.VISIBLE);
        View announce = tv;
        announce.announceForAccessibility(msg);
        if (input != null) {
            input.setContentDescription(msg + "，" + input.getHint());
            input.requestFocus();
        }
    }

    private void clearErr(TextView tv, EditText input) {
        if (tv != null) tv.setVisibility(View.GONE);
        if (input != null) input.setContentDescription(input.getHint() + "");
    }

    private void clearAllErr() {
        clearErr(errAcc, etAccount);
        clearErr(errPwd, etPwd);
        clearErr(errCap, etCap);
        if (hintPwd2 != null) hintPwd2.setVisibility(View.GONE);
        tvErr.setVisibility(View.GONE);
    }

    /* ---------------- 提交 ---------------- */

    private void submit() {
        if (busy) return;
        clearAllErr();

        String acc = etAccount.getText().toString().trim();
        String pwd = etPwd.getText().toString();
        String pwd2 = etPwd2.getText().toString();
        String cap = etCap.getText().toString();
        String expect = capView.code();

        AuthStore.Res r = regMode
                ? AuthStore.register(this, acc, pwd, pwd2, cap, expect)
                : AuthStore.login(this, acc, pwd, cap, expect);

        if (!r.ok) {
            if ("msg".equals(r.field)) {
                tvErr.setText(r.msg);
                tvErr.setVisibility(View.VISIBLE);
                tvErr.announceForAccessibility(r.msg);
                capView.newCode();
                etCap.setText("");
            } else if ("acc".equals(r.field)) {
                showErr(errAcc, etAccount, r.msg);
            } else if ("pwd".equals(r.field)) {
                showErr(errPwd, etPwd, r.msg);
                capView.newCode();
                etCap.setText("");
            } else if ("pwd2".equals(r.field)) {
                hintPwd2.setVisibility(View.VISIBLE);
                hintPwd2.setText(r.msg);
                hintPwd2.setTextColor(0xFFAF372B);
                etPwd2.requestFocus();
            } else if ("cap".equals(r.field)) {
                showErr(errCap, etCap, r.msg);
                capView.newCode();
                etCap.setText("");
            }
            spk.buzz(30);
            return;
        }

        busy = true;
        btnSubmit.setEnabled(false);
        // 注册完直接给长期登录，不然一关 App 又得重输一遍
        AuthStore.saveSession(this, r.account, regMode || cbRemember.isChecked());
        spk.say(regMode ? "注册成功，正在进入" : "登录成功");
        Toast.makeText(this, regMode ? "注册成功，已为你登录" : "欢迎回来，" + r.account, Toast.LENGTH_SHORT).show();

        btnSubmit.postDelayed(this::gotoMain, 350);
    }

    private void gotoMain() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            startActivity(i);
        } catch (Throwable e) {
            CrashLog.save(this, "LoginActivity.gotoMain", e);
        }
        finish();
    }

    /* ---------------- 小工具 ---------------- */

    /** 只要 onTextChanged 的 TextWatcher，省得每次都写三个空方法 */
    private static final class SimpleWatcher implements android.text.TextWatcher {
        private final Runnable r;

        SimpleWatcher(Runnable r) {
            this.r = r;
        }

        @Override
        public void beforeTextChanged(CharSequence s, int st, int c, int a) {
        }

        @Override
        public void onTextChanged(CharSequence s, int st, int b, int c) {
        }

        @Override
        public void afterTextChanged(android.text.Editable s) {
            if (r != null) r.run();
        }
    }
}
