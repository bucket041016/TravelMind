#!/bin/bash
# 在 Ubuntu 24.04 ARM64 上执行；不加载 .env，也不接收远程命令参数。
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export GIT_TERMINAL_PROMPT=0
export LC_ALL=C.UTF-8
umask 077

readonly APP_DIR=/opt/travelmind
readonly PYTHON=$APP_DIR/.venv/bin/python
readonly PIP=$APP_DIR/.venv/bin/pip
readonly LOCK_FILE=/var/lock/travelmind-deploy.lock
readonly AUDIT_LOG=/var/log/travelmind-deploy.log
readonly BACKUP_DIR=/var/backups/travelmind
readonly MAIN_REFSPEC='+refs/heads/main:refs/remotes/origin/main'
readonly -a SERVICES=(travelmind-mcp travelmind-web)
readonly -a PROTECTED=(.env data .venv)

PREV_SHA=-
TARGET_SHA=-
PREV_BRANCH=-
RESULT=failed
PIP_ATTEMPTED=0
PATH_LIST=
START_SECONDS=$SECONDS

say() { printf '%s\n' "$*" >&2; }
die() { say "$*"; exit 1; }

# 禁用部署工作树中的 Git 钩子；不允许检出操作递归修改子模块。
repo_git() { git -c core.hooksPath=/dev/null -c submodule.recurse=false "$@"; }

finish() {
  local rc=$? after_sha=-
  trap - EXIT
  if [[ -n $PATH_LIST ]]; then
    rm -f -- "$PATH_LIST" || true
  fi
  if [[ $PREV_SHA != - ]]; then
    after_sha=$(repo_git rev-parse --verify HEAD 2>/dev/null) || after_sha=-
  fi
  if ! printf '%s prev=%s branch=%s target=%s after=%s result=%s seconds=%s\n' \
    "$(date -u +%FT%TZ)" "$PREV_SHA" "$PREV_BRANCH" "$TARGET_SHA" "$after_sha" \
    "$RESULT" "$((SECONDS - START_SECONDS))" >> "$AUDIT_LOG"; then
    say '写入 TravelMind 部署审计日志失败。'
    if (( rc == 0 )); then rc=1; fi
  fi
  exit "$rc"
}

# reset --hard 会删除挡路的未跟踪文件。对比目标树与全部未跟踪路径
# （包括被忽略的路径），覆盖同名、文件/目录互换和嵌套仓库三种情形。
check_untracked_collisions() {
  local target=$1 path parent
  local -A files=() dirs=()
  repo_git ls-tree -rz --name-only "$target" > "$PATH_LIST" || return 1
  while IFS= read -r -d '' path; do
    files["$path"]=1
    parent=$path
    while [[ $parent == */* ]]; do
      parent=${parent%/*}
      dirs["$parent"]=1
    done
  done < "$PATH_LIST"

  repo_git ls-files --others -z -- . ':(exclude).env' ':(exclude)data' ':(exclude).venv' > "$PATH_LIST" || return 1
  while IFS= read -r -d '' path; do
    path=${path%/}
    if [[ ${files[$path]+x} || ${dirs[$path]+x} ]]; then
      say '未跟踪路径与目标版本冲突，已中止；请在服务器上人工检查。'
      return 1
    fi
    parent=$path
    while [[ $parent == */* ]]; do
      parent=${parent%/*}
      if [[ ${files[$parent]+x} ]]; then
        say '未跟踪路径与目标版本冲突，已中止；请在服务器上人工检查。'
        return 1
      fi
    done
  done < "$PATH_LIST"
}

hard_reset() {
  check_untracked_collisions "$1" || return 1
  (umask 022; repo_git reset --hard "$1") >/dev/null
}

install_dependencies() (
  umask 022
  # 安装器可能打印带凭据的软件源地址，只输出阶段结果。
  "$PIP" install --disable-pip-version-check -r requirements.txt >/dev/null 2>&1
)

wait_healthy() {
  # 给整个检查循环设置硬上限，不让单次慢请求把窗口拖长。
  timeout 30s /bin/bash -c '
    while true; do
      if systemctl is-active --quiet travelmind-mcp &&
         systemctl is-active --quiet travelmind-web &&
         "$1" -I -c "import socket; socket.create_connection((\"127.0.0.1\", 8098), timeout=1).close()" 2>/dev/null &&
         curl -q --noproxy "*" -fsS --max-time 3 http://127.0.0.1:8010/ >/dev/null 2>&1 &&
         curl -q --noproxy "*" -fsS --max-time 3 http://127.0.0.1:8010/api/presets >/dev/null 2>&1; then
        exit 0
      fi
      sleep 1
    done
  ' _ "$PYTHON"
}

rollback() {
  local current
  current=$(repo_git rev-parse --verify HEAD) || return 1
  if ! repo_git cat-file -e "${PREV_SHA}^{commit}" || [[ $current == "$PREV_SHA" ]]; then
    say '部署前后版本相同或旧提交不可用，跳过代码回滚。'
    return 2
  fi

  say "正在回滚到 $PREV_SHA。"
  hard_reset "$PREV_SHA" || return 1
  if (( PIP_ATTEMPTED )); then
    install_dependencies || return 1
  fi
  systemctl restart "${SERVICES[@]}" || return 1
  wait_healthy || return 1
}

fail_release() {
  local reason=$1 rollback_rc=0
  say "部署失败：$reason"
  rollback || rollback_rc=$?
  case $rollback_rc in
    0) RESULT=rolled-back; say '已回滚，旧版本健康检查通过。' ;;
    2) RESULT=failed-no-rollback ;;
    *) RESULT=rollback-failed; say '自动回滚未完成，请立即人工排查。' ;;
  esac
  journalctl -n 40 -u travelmind-mcp -u travelmind-web --no-pager || true
  exit 1
}

[[ $EUID -eq 0 ]] || die '请由具备系统服务管理权限的 root 安装并运行部署脚本。'
# 拒绝借由审计文件符号链接写入其他路径。
[[ ! -L $AUDIT_LOG && ( ! -e $AUDIT_LOG || ( -f $AUDIT_LOG && -O $AUDIT_LOG ) ) ]] || die '审计日志路径异常。'
: >> "$AUDIT_LOG" || die '请检查部署审计日志的写入权限。'
trap finish EXIT
[[ ! -L $LOCK_FILE && ( ! -e $LOCK_FILE || ( -f $LOCK_FILE && -O $LOCK_FILE ) ) ]] || die '部署锁文件路径异常。'
exec 9>> "$LOCK_FILE" || die '打开部署锁文件失败。'
if ! flock -n 9; then
  RESULT=lock-busy
  die '已有部署正在运行，本次退出。'
fi

cd -- "$APP_DIR" || die '部署目录不存在。'
[[ $(pwd -P) == "$APP_DIR" && $(repo_git rev-parse --show-toplevel) == "$APP_DIR" ]] ||
  die '部署目录必须是固定路径下的独立 Git 工作树。'
[[ -f .env && -f data/amap_poi_corpus.db ]] || die '缺少 .env 或 data/amap_poi_corpus.db。'
[[ ! -L .venv && ! -L .venv/bin && ! -L $PIP && -x $PYTHON && -x $PIP ]] || die '请先准备部署目录下的 Python 虚拟环境。'
PREV_SHA=$(repo_git rev-parse --verify 'HEAD^{commit}') || die '部署前提交不可用。'
PREV_BRANCH=$(repo_git symbolic-ref --quiet --short HEAD) || PREV_BRANCH=detached
say "部署前分支：$PREV_BRANCH，提交：$PREV_SHA。"

refspecs=$(repo_git config --get-all remote.origin.fetch) || refspecs=
case $'\n'"$refspecs"$'\n' in
  *$'\n''+refs/heads/*:refs/remotes/origin/*'$'\n'*|*$'\n''refs/heads/*:refs/remotes/origin/*'$'\n'*|\
  *$'\n'"$MAIN_REFSPEC"$'\n'*|*$'\n'"${MAIN_REFSPEC#+}"$'\n'*) ;;
  *) repo_git config --local --add remote.origin.fetch "$MAIN_REFSPEC" || die '设置 main 的 fetch refspec 失败。' ;;
esac
repo_git fetch origin main >/dev/null 2>&1 || die '拉取 origin main 失败，请检查服务器的只读仓库凭据及远端设置。'
TARGET_SHA=$(repo_git rev-parse --verify 'refs/remotes/origin/main^{commit}') || die 'origin/main 不可用。'
[[ $TARGET_SHA == "$(repo_git rev-parse --verify 'FETCH_HEAD^{commit}')" ]] ||
  die 'origin/main 与本次拉取结果不一致，请检查 origin 的 fetch refspec。'

# 同时检查索引和新旧提交，防止受保护目录被添加或移出版本控制。
for ref in "$PREV_SHA" "$TARGET_SHA"; do
  protected=$(repo_git ls-tree --name-only "$ref" -- "${PROTECTED[@]}") || die '检查受保护路径失败。'
  [[ -z $protected ]] || die '目标或当前提交跟踪了受保护路径，已中止。'
done
protected=$(repo_git ls-files -- "${PROTECTED[@]}") || die '检查索引中的受保护路径失败。'
[[ -z $protected ]] || die 'Git 索引跟踪了受保护路径，已中止。'

[[ ! -L $BACKUP_DIR && ( ! -e $BACKUP_DIR || ( -d $BACKUP_DIR && -O $BACKUP_DIR ) ) ]] || die '部署备份目录路径异常。'
install -d -m 0700 -- "$BACKUP_DIR" || die '创建部署备份目录失败。'
PATH_LIST=$(mktemp "$BACKUP_DIR/.deploy-paths.XXXXXXXX") || die '创建部署检查临时文件失败。'
# 未结束的 Git 操作不应由部署脚本清理，普通补丁无法保留这些状态。
for state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply sequencer; do
  state_path=$(repo_git rev-parse --git-path "$state") || die '检查 Git 操作状态失败。'
  [[ ! -e $state_path ]] || die '有未完成的 Git 操作，请先在服务器上处理。'
done
dirty=$(repo_git status --porcelain=v1 --untracked-files=no) || die '检查工作区状态失败。'
if [[ -n $dirty ]]; then
  # 分开保存索引和工作树的差异（含二进制），避免两层改动相互抵消。
  unmerged=$(repo_git ls-files -u) || die '检查合并状态失败。'
  [[ -z $unmerged ]] || die '索引存在未解决的冲突，请先在服务器上处理。'
  stamp=$(date -u +%Y%m%dT%H%M%S%NZ)
  patch=$BACKUP_DIR/dirty-$stamp.patch
  (set -o noclobber; repo_git diff --binary --no-ext-diff --no-textconv --cached HEAD -- > "$BACKUP_DIR/dirty-$stamp-staged.patch" &&
    repo_git diff --binary --no-ext-diff --no-textconv -- > "$patch") || die '备份未提交改动失败，未重置工作树。'
  say "已备份未提交改动：$patch（另有同时间戳的 -staged.patch）。"
  check_untracked_collisions "$TARGET_SHA" || die '未重置当前工作树。'
  hard_reset "$PREV_SHA" || die '清理已备份的受跟踪改动失败。'
else
  check_untracked_collisions "$TARGET_SHA" || die '未切换当前工作树。'
fi

# 工作树代码须可供服务账户读取；其余备份、锁和审计仍用 077。
# 不使用强制检出；显式拒绝覆盖被 Git 忽略的文件。
(umask 022; repo_git checkout --no-overwrite-ignore -B main origin/main) >/dev/null 2>&1 ||
  die '切换到 origin/main 失败，请检查未跟踪文件冲突或 Git 工作树状态。'

if [[ ${FORCE_PIP:-0} == 1 || "$(repo_git rev-parse "$PREV_SHA:requirements.txt" 2>/dev/null)" != \
                              "$(repo_git rev-parse "$TARGET_SHA:requirements.txt" 2>/dev/null)" ]]; then
  PIP_ATTEMPTED=1
  install_dependencies || fail_release 'Python 依赖安装失败。'
else
  say 'requirements.txt 未变化，跳过依赖安装。'
fi

[[ -d sync && ! -L sync ]] || fail_release 'sync 不是部署目录下的实际目录。'
(umask 022; "$PYTHON" -m compileall -q "$APP_DIR/sync") || fail_release 'Python 字节码编译检查失败。'
systemctl restart "${SERVICES[@]}" || fail_release 'systemd 服务重启失败。'
wait_healthy || fail_release '30 秒内健康检查未通过。'

RESULT=success
say "部署成功：$PREV_SHA → $TARGET_SHA。"
