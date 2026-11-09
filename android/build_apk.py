#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
知途手机 APP — 手工构建 APK

为什么不用 Gradle：
  这台机器上网要走代理，而代理会拒绝 Java 的 HTTPS 隧道（502），
  Gradle 拉不到 AGP 插件。所以直接用 Android SDK 自带工具链构建，
  只依赖 aapt2 / javac / d8 / zipalign / apksigner，全程离线可重复。

用法：
  python build_apk.py                    # 用默认 SDK 路径
  python build_apk.py --sdk D:/sdk       # 指定 SDK
产物：build/zhitu-cane.apk
"""

import argparse
import os
import re
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, 'app', 'src', 'main')
BUILD = os.path.join(HERE, 'build')

PKG = 'com.zhitu.cane'
# 24 → 21：装在 Android 5.0 起的机器上。24 会把 5.x/6.x 的老机器直接判成"不兼容"，
# 而这几个版本仍然有不少人在用（尤其是给长辈/辅助场景准备的备用机）。
MIN_SDK = 21
TARGET_SDK = 34


def read_version():
    """版本号只认 BuildConfigVersion.java，避免脚本和代码对不上。"""
    p = os.path.join(APP, 'java', 'com', 'zhitu', 'cane', 'BuildConfigVersion.java')
    with open(p, encoding='utf-8') as f:
        s = f.read()
    name = re.search(r'NAME\s*=\s*"([^"]+)"', s).group(1)
    code = int(re.search(r'CODE\s*=\s*(\d+)', s).group(1))
    return code, name

JAVA_HOME_DEFAULT = os.path.join(
    os.path.dirname(HERE), '.workbuddy', 'tools', 'jdk-17.0.2')
SDK_DEFAULT = os.path.join(
    os.path.dirname(HERE), '.workbuddy', 'tools', 'android-sdk')


def run(cmd, **kw):
    print('  $', ' '.join(str(c) for c in cmd)[:160])
    # Windows 控制台输出是 GBK，直接按 utf-8 解码会炸在后台线程里
    r = subprocess.run(cmd, capture_output=True, encoding='utf-8',
                       errors='replace', **kw)
    if r.returncode != 0:
        print(r.stdout[-3000:])
        print(r.stderr[-3000:], file=sys.stderr)
        raise SystemExit('命令失败，退出码 %d' % r.returncode)
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sdk', default=SDK_DEFAULT)
    ap.add_argument('--java', default=JAVA_HOME_DEFAULT)
    ap.add_argument('--out', default=os.path.join(BUILD, 'zhitu-cane.apk'))
    a = ap.parse_args()

    sdk = os.path.abspath(a.sdk)
    jdk = os.path.abspath(a.java)
    java = os.path.join(jdk, 'bin', 'java.exe')
    javac = os.path.join(jdk, 'bin', 'javac.exe')
    keytool = os.path.join(jdk, 'bin', 'keytool.exe')

    bt_dir = None
    bt_root = os.path.join(sdk, 'build-tools')
    if os.path.isdir(bt_root):
        cands = sorted(os.listdir(bt_root))
        if cands:
            bt_dir = os.path.join(bt_root, cands[-1])
    if not bt_dir:
        raise SystemExit('找不到 build-tools，检查 --sdk')

    plat = os.path.join(sdk, 'platforms', 'android-34')
    android_jar = os.path.join(plat, 'android.jar')
    if not os.path.isfile(android_jar):
        raise SystemExit('找不到 android.jar：' + android_jar)

    aapt2 = os.path.join(bt_dir, 'aapt2.exe')
    zipalign = os.path.join(bt_dir, 'zipalign.exe')
    d8_jar = os.path.join(bt_dir, 'lib', 'd8.jar')
    apksigner_jar = os.path.join(bt_dir, 'lib', 'apksigner.jar')
    for p in (aapt2, zipalign, d8_jar, apksigner_jar):
        if not os.path.isfile(p):
            raise SystemExit('缺少工具：' + p)

    print('SDK      ', sdk)
    print('build-tools', os.path.basename(bt_dir))
    print('JDK      ', jdk)

    # ---- 清理 ----
    for d in ('res-compiled', 'gen', 'classes', 'dex', 'staging'):
        shutil.rmtree(os.path.join(BUILD, d), ignore_errors=True)
    os.makedirs(BUILD, exist_ok=True)

    # ---- 1. manifest 补 package 属性 ----
    # AGP 8 用 namespace 代替 manifest 的 package，但 aapt2 需要它
    ver_code, ver_name = read_version()
    print('版本     ', ver_name, '(versionCode %d)' % ver_code)
    src_manifest = os.path.join(APP, 'AndroidManifest.xml')
    with open(src_manifest, encoding='utf-8') as f:
        mani = f.read()
    if 'package=' not in mani.split('>', 1)[0]:
        # aapt2 需要 package/versionCode/versionName；AGP 那边用 build.gradle 提供，
        # 所以只改临时副本，不动源文件
        mani = mani.replace(
            '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
            ('<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n'
             '    package="%s"\n'
             '    android:versionCode="%d"\n'
             '    android:versionName="%s">') % (PKG, ver_code, ver_name),
            1)
    staging = os.path.join(BUILD, 'staging')
    os.makedirs(staging, exist_ok=True)
    tmp_manifest = os.path.join(staging, 'AndroidManifest.xml')
    with open(tmp_manifest, 'w', encoding='utf-8') as f:
        f.write(mani)

    # ---- 2. 编译资源 ----
    print('\n[1/6] aapt2 compile')
    res_zip = os.path.join(BUILD, 'res-compiled.zip')
    run([aapt2, 'compile', '--dir', os.path.join(APP, 'res'), '-o', res_zip])

    # ---- 3. 链接资源，生成 R.java ----
    print('\n[2/6] aapt2 link')
    gen = os.path.join(BUILD, 'gen')
    os.makedirs(gen, exist_ok=True)
    unaligned = os.path.join(BUILD, 'app-unaligned.apk')
    run([aapt2, 'link',
         '-o', unaligned,
         '-I', android_jar,
         '--manifest', tmp_manifest,
         '-R', res_zip,
         '--java', gen,
         '--min-sdk-version', str(MIN_SDK),
         '--target-sdk-version', str(TARGET_SDK),
         '--auto-add-overlay'])

    # ---- 4. 编译 Java ----
    print('\n[3/6] javac')
    srcs = []
    for root, _, files in os.walk(os.path.join(APP, 'java')):
        for f in files:
            if f.endswith('.java'):
                srcs.append(os.path.join(root, f))
    rjava = os.path.join(gen, PKG.replace('.', os.sep), 'R.java')
    if os.path.isfile(rjava):
        srcs.append(rjava)
    classes = os.path.join(BUILD, 'classes')
    os.makedirs(classes, exist_ok=True)
    arg_file = os.path.join(staging, 'sources.txt')
    with open(arg_file, 'w', encoding='utf-8') as f:
        for s in srcs:
            f.write('"%s"\n' % s.replace('\\', '/'))
    run([javac, '-encoding', 'UTF-8', '-source', '17', '-target', '17',
         '-classpath', android_jar, '-d', classes, '@' + arg_file])

    # ---- 5. d8 转 dex ----
    print('\n[4/6] d8')
    class_files = []
    for root, _, files in os.walk(classes):
        for f in files:
            if f.endswith('.class'):
                class_files.append(os.path.join(root, f))
    dex_dir = os.path.join(BUILD, 'dex')
    os.makedirs(dex_dir, exist_ok=True)
    run([java, '-cp', d8_jar, 'com.android.tools.r8.D8',
         '--lib', android_jar, '--min-api', str(MIN_SDK),
         '--output', dex_dir] + class_files)

    # ---- 6. 合入 dex ----
    print('\n[5/6] 打包 dex')
    dex = os.path.join(dex_dir, 'classes.dex')
    if not os.path.isfile(dex):
        raise SystemExit('d8 没产出 classes.dex')
    with zipfile.ZipFile(unaligned, 'a', zipfile.ZIP_DEFLATED) as z:
        z.write(dex, 'classes.dex')

    aligned = os.path.join(BUILD, 'app-aligned.apk')
    if os.path.exists(aligned):
        os.remove(aligned)
    run([zipalign, '-f', '4', unaligned, aligned])

    # ---- 7. 签名 ----
    print('\n[6/6] apksigner')
    ks = os.path.join(HERE, 'debug.keystore')
    if not os.path.isfile(ks):
        run([keytool, '-genkeypair', '-keystore', ks,
             '-storepass', 'android', '-alias', 'androiddebugkey',
             '-keypass', 'android', '-keyalg', 'RSA', '-keysize', '2048',
             '-validity', '10000',
             '-dname', 'CN=Android Debug,O=Android,C=US'])

    if os.path.exists(a.out):
        os.remove(a.out)
    os.makedirs(os.path.dirname(a.out), exist_ok=True)
    # 三种签名全开：v1 是 Android 7.0 以下唯一认得的方式（缺它，5.x/6.x 会报
    # "解析包错误"）；v2 供 7.0–10；v3 供 11 以上。之前只出了 v2/v3。
    run([java, '-jar', apksigner_jar, 'sign',
         '--ks', ks, '--ks-pass', 'pass:android',
         '--key-pass', 'pass:android',
         '--min-sdk-version', str(MIN_SDK),
         '--v1-signing-enabled', 'true',
         '--v2-signing-enabled', 'true',
         '--v3-signing-enabled', 'true',
         '--out', a.out, aligned])

    # ---- 验证 ----
    print('\n验证签名')
    run([java, '-jar', apksigner_jar, 'verify', '--verbose', a.out])

    size = os.path.getsize(a.out)
    print('\n构建成功：%s（%.1f MB）' % (a.out, size / 1048576.0))


if __name__ == '__main__':
    main()
