# TravelMind CI/CD 运维手册

## 流水线与发布条件

`.github/workflows/ci-cd.yml` 在推送到 `main`、面向 `main` 的 PR 和手动运行时触发。

| 作业 | 检查内容 |
| --- | --- |
| `backend-ci` | Python 3.12 和 Node.js 20；检查 `sync/` 与 `web/app.js` 语法，运行单元测试和离线发布质量门。 |
| `e2e-ci` | Python 3.12 和 Node.js 20；使用 Chromium 跑桌面、移动端离线测试。失败时保留已有的 `playwright-report` 报告 7 天。 |
| `deploy` | 两项 CI 均通过后，仅 `main` 推送或未选 `skip_deploy` 的手动运行触发部署。PR 不部署。生产部署串行执行，正在运行的部署不会被新的运行取消。 |

CI 不需要业务 API 密钥。Windows 上 `npm run test:e2e` 默认使用 `.venv\Scripts\python.exe`；Linux/macOS 优先使用 `.venv/bin/python`，否则使用 `python3`。可用 `E2E_PYTHON` 指定解释器名称或路径（不附加参数）；Ubuntu CI 使用 `python`。

服务器部署时拉取当时的 `origin/main`，而不是按触发工作流的 SHA 固定版本。请将 `backend-ci` 和 `e2e-ci` 设为 `main` 的必需状态检查并限制直接推送；以服务器审计日志中的 `target` 和 `after` 为准核对实际版本。

## GitHub Secrets

在仓库 **Settings → Secrets and variables → Actions → New repository secret** 中配置：

| Secret | 用途 |
| --- | --- |
| `DEPLOY_SSH_KEY` | 必填。用于触发部署的专用 SSH 私钥，粘贴完整多行内容。CI 为非交互模式，请为此流程使用独立、无需口令的密钥，并限制对应公钥权限。 |
| `DEPLOY_HOST` | 可选，默认 `158.101.155.82`。 |
| `DEPLOY_USER` | 可选，默认 `root`。当前脚本需要 root 权限管理这两个 systemd 单元，SSH 用户须与服务端强制命令的配置一致。 |
| `DEPLOY_PORT` | 可选，默认 `22`。 |
| `DEPLOY_KNOWN_HOSTS` | 强烈建议配置。通过可信的服务器控制台或资产记录核对主机公钥指纹，再填入完整的 `known_hosts` 行；非默认端口使用 `[主机]:端口` 格式。 |

若未配置 `DEPLOY_KNOWN_HOSTS`，工作流会退回 `ssh-keyscan`。这只能获得当前连接方的主机密钥，缺少独立身份验证；生产环境应固定已核验的主机公钥。工作流开启严格主机校验，只在 `$RUNNER_TEMP` 写入权限为 `600` 的私钥，并在作业结束时清理临时 SSH 文件。

## 首次安装（Ubuntu 24.04 ARM64）

1. 通过现有管理通道确认 `/opt/travelmind` 是独立的 Git 工作树，`origin` 已配置可信的只读仓库凭据，Linux 检出使用 LF（`core.autocrlf=false`）。部署及仓库凭据应分别管理；服务进程和非管理员账户不得拥有部署脚本、Git 工作树代码、`.git` 或虚拟环境的写权限。
2. 确认 `/opt/travelmind/.env`、`/opt/travelmind/data/amap_poi_corpus.db` 已在服务器就位，`travelmind-mcp` 和 `travelmind-web` 单元已存在。虚拟环境应由管理员事先建好并安装 `requirements.txt`；脚本在新旧版本依赖清单一致时默认跳过安装。仅给 TravelMind 服务账户所需的配置读取与运行数据读写权限。
3. 通过管理员终端审核仓库版本后，将部署脚本安装到固定路径。以后变更脚本也要由管理员审核并重新安装；普通部署不会替换强制命令。

   ```bash
   sudo install -o root -g root -m 0755 /opt/travelmind/deploy/deploy.sh /usr/local/bin/deploy-travelmind.sh
   ```

4. 为 CI 生成单独的密钥对，将公钥加入目标账号的 `authorized_keys`（默认 `/root/.ssh/authorized_keys`）。该条目必须启用固定命令和 SSH 限制；确保目录和文件权限分别为 `700` 和 `600`。

   ```text
   restrict,command="/usr/local/bin/deploy-travelmind.sh" ssh-ed25519 <专用公钥内容> travelmind-ci
   ```

   `restrict` 禁用转发和伪终端等功能。CI 发送的 `deploy` 仅作占位；服务器固定执行安装后的脚本，脚本忽略客户端命令。不要为这把密钥配置普通 shell 登录。

## 手动触发与部署边界

- 在 **Actions → TravelMind CI/CD → Run workflow** 中选择 `main`。勾选 `skip_deploy` 只跑 CI；不勾选时两项 CI 通过后会重新部署当前 `origin/main`。
- 服务器管理员也可直接运行 `sudo /usr/local/bin/deploy-travelmind.sh`。若虚拟环境需重新安装当前清单，运行 `sudo FORCE_PIP=1 /usr/local/bin/deploy-travelmind.sh`。两种方式使用同一把锁。
- 脚本只在 `/opt/travelmind` 同步代码，保护 `.env`、`.venv` 的检出路径和整个 `data/`（含 `amap_poi_corpus.db`、`travelmind.db` 及 SQLite 伴生文件）。脚本既不删除部署根目录，也不执行 `git clean`；仅重启 `travelmind-mcp`、`travelmind-web`，与 `/opt/minecraft`、`/opt/palworld` 及其他服务隔离。
- 锁文件是 `/var/lock/travelmind-deploy.lock`。部署前如发现已跟踪改动，脚本将暂存区与工作树差异分别记录到 `/var/backups/travelmind/dirty-<时间戳>-staged.patch` 与 `dirty-<时间戳>.patch`。与目标检出冲突的未跟踪文件（含被忽略的文件）需要管理员先检查和处理。补丁可能包含敏感内容，请保存在服务器上并按保留策略清理。
- 重启前编译 `sync/`。重启后最多等待 30 秒，检查两个 systemd 单元、MCP 的 TCP `8098` 和 Web 的 `8010/`、`8010/api/presets`。Nginx 配置参考 `deploy/nginx.conf.example`；发布探活直连环回地址，不依赖 Nginx 或公网。

## 失败与回滚排查

新版本依赖安装、编译、重启或探活失败时，若旧 SHA 有效且与当前版本不同，脚本会恢复旧提交，必要时重新安装旧依赖，然后重启并验证旧服务。即使回滚成功，该次工作流仍显示失败。回滚只处理代码和依赖，不还原 `.env` 或数据库。若部署前不是 `main`，会记录原分支；回滚恢复原提交而不是切回原分支。若新旧 SHA 相同，则没有代码回滚目标。

```bash
sudo tail -n 20 /var/log/travelmind-deploy.log
sudo journalctl -n 40 -u travelmind-mcp -u travelmind-web --no-pager
sudo systemctl status travelmind-mcp travelmind-web --no-pager
sudo /opt/travelmind/.venv/bin/python -I -c 'import socket; socket.create_connection(("127.0.0.1", 8098), timeout=1).close()'
curl -fsS --max-time 3 http://127.0.0.1:8010/ >/dev/null
curl -fsS --max-time 3 http://127.0.0.1:8010/api/presets >/dev/null
```

审计日志记录 UTC 时间、部署前分支、部署前 SHA、目标 SHA、最终 SHA、结果和耗时，不记录密钥。`rolled-back` 表示旧版本恢复且通过探活，`rollback-failed` 表示需立即人工排查，`failed-no-rollback` 表示此次没有可用的回滚目标，`lock-busy` 表示已有部署正在运行。服务日志应保持脱敏，分享排查信息前请再次检查。

若需人工回滚，先暂停 GitHub 自动部署，核对审计里的旧 SHA，并在管理终端持有同一把锁。优先在受保护的 `main` 上正常提交回退并重新走 CI；紧急情况才在服务器检出旧提交。请先检查工作区和目标提交，确认受保护路径没有被 Git 跟踪、工作区改动已备份，再执行下列命令（替换 `<已验证的旧提交SHA>`，保持在同一个持锁 shell 中）：

```bash
sudo flock -n /var/lock/travelmind-deploy.lock /bin/bash
cd /opt/travelmind
sha='<已验证的旧提交SHA>'
git status --short
git cat-file -e "$sha^{commit}"
git ls-files -- .env data .venv
git ls-tree --name-only "$sha" -- .env data .venv
# 确认上述检查结果后再继续；拒绝覆盖与目标冲突的未跟踪文件。
git -c core.hooksPath=/dev/null -c submodule.recurse=false checkout --no-overwrite-ignore --detach "$sha"
/opt/travelmind/.venv/bin/pip install --disable-pip-version-check -r requirements.txt
/opt/travelmind/.venv/bin/python -m compileall -q /opt/travelmind/sync
systemctl restart travelmind-mcp travelmind-web
# 执行上方的探活命令，确认服务恢复后退出持锁 shell。
exit
```

手动检出不是永久回退：恢复自动部署之前，应先让 `main` 回到可发布状态，否则下一次部署仍会同步当前 `origin/main`。如需恢复已备份的未提交改动，在单独工作树检出审计中的旧 SHA，先对 `-staged.patch` 使用 `git apply --index`，再对工作树补丁使用 `git apply`；跳过空补丁，避免直接在生产工作树应用本地改动。
