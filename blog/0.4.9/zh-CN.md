---
slug: installer-restores-its-packaged-lockfile
title: 修好安装器的完整性校验
description: Hulala 0.4.9 修复安装器在装完依赖后覆盖包内锁文件导致的完整性校验失败，macOS 与 Linux arm64 都能正常安装。
date: 2026-12-16
version: 0.4.9
---

全新安装 Hulala 0.4.8 时，可能会在 npm 装完依赖之后停在一句 `Integrity mismatch: runtime/package-lock.json`。刚解压出来的文件本身没有坏：安装器改了其中一个文件，然后又拿安装前写好的 manifest 去校验它，自然对不上。

## 安装器改了什么

每个平台的归档都带着自己的一份 `runtime/package-lock.json`，在打包机上由 npm 生成。发布索引里只公开一份共享锁，让 `hulala install` 可以下载同一份不可变的依赖描述。安装器把这份共享锁写进解压后的 `runtime/package-lock.json`，执行 `npm ci`，之后再复制并校验整个程序包。

如果打包机上 npm 生成的锁和共享锁字节完全相同，这一步不会出错。这次发布里，npm 在部分 runner 上对几个嵌套依赖做了不同的提升，于是 macOS 两个归档和 Linux arm64 归档里的锁，与 Linux x64 那份共享锁不一样。`verifyPackage` 的哈希校验发现了文件变化：Linux x64 装上了，另外三个平台停在这里。

## 0.4.9 现在怎么做

`ensureRuntimeDependencies` 现在会在动手之前先读一份包内原来的锁。`npm ci` 仍然使用发布索引里的共享锁，它是经过验证的那份依赖清单；但无论安装成功还是失败，结束后都会把归档自带的锁放回去。依赖树放在 `runtime/node_modules`，package manifest 本来就忽略这个目录，所以最终通过校验的，正是当初下载下来的那个归档。

这次还补了一个回归测试：用假的 npm 脚本模拟安装，只有拿到共享锁才会成功退出；安装结束后断言包内锁文件一个字节都没变，并且依赖树写上了安装标记。运行时清单也固定了 `@deepseek-ai/cordis-plugin-timer` 1.3.0，让 npm 按自带的 Cordis 4.2.0 解析依赖，不再被要求新 Cordis 的 timer 补丁卡住。

## 怎么升级

如果你已经装上 0.4.8 并能运行，`hulala update` 会切到 0.4.9。如果安装停在完整性校验那条错误，重新执行同一条安装命令即可拿到修复后的归档，不需要手动清理缓存。GitHub 上 0.4.8 的 Release 会保留在历史里，但下载网关和官网的 stable、latest 都已经指向 0.4.9。

安装仍然会在本机没有依赖树时从 npm registry 安装依赖，也仍然要求 Node.js 24.22.3 或更高版本，或者由安装器下载并校验自己的 Node。唯一不再发生的事，是把安装器临时替换锁文件误判成下载损坏。

通过[下载页面](/download/) 安装 Hulala，或者读上一个版本关于[编辑器里直接粘贴截图和可见粗体](/zh-CN/blog/paste-screenshots-and-visible-bold-in-editor/) 的发布说明。
