# Grimm OS: the terminal's prompt, history and completion. Sourced at the end of ~/.bashrc
# (new users get the line from /etc/skel/.bashrc). To turn it off, remove that line or set GRIMM_PROMPT=0 above it.
#
#   ✓ make · 12s                       after a command that took 2 s or more (✕ exit 2 when it failed)
#
#   ~/projects/grimm-os  main ●
#   ❯                                  red when the last command failed
#
# Pure bash: one `git diff` per prompt inside a git folder, nothing outside one.
# In Grimm Terminal ($GRIMM_TERMINAL) it also reports each command's start and exit code and the folder to the tab.

case $- in *i*) ;; *) return ;; esac
[ "${GRIMM_PROMPT:-1}" = 0 ] && return

# ---------- history: long, shared between tabs, no duplicates
HISTSIZE=50000
HISTFILESIZE=100000
HISTCONTROL=ignoreboth:erasedups
HISTTIMEFORMAT='%F %T  '
shopt -s histappend cmdhist

# ---------- completion: ignore case, list choices on the first Tab, colour by file type
bind 'set completion-ignore-case on' 2>/dev/null
bind 'set completion-map-case on' 2>/dev/null
bind 'set show-all-if-ambiguous on' 2>/dev/null
bind 'set colored-stats on' 2>/dev/null
bind 'set mark-symlinked-directories on' 2>/dev/null
bind 'set colored-completion-prefix on' 2>/dev/null
shopt -s autocd cdspell dirspell globstar checkwinsize 2>/dev/null

# ---------- Ctrl+R: search past commands with fzf (Ctrl+T picks a file, Alt+C jumps to a folder)
if command -v fzf >/dev/null; then
  export FZF_DEFAULT_OPTS="--height=45% --layout=reverse --border=rounded --info=inline-right --prompt='❯ ' --pointer='▌' \
--color=16,fg+:-1,bg+:-1,hl:5,hl+:5,prompt:5,pointer:5,marker:5,info:8,border:8,spinner:5"
  export FZF_CTRL_R_OPTS="--no-sort --exact"
  eval "$(fzf --bash 2>/dev/null)"
fi

# ---------- saved commands, Discord style:  ,save "cmd" [uses] [name]   ,run name   ,delete name   ,list   ,help
# Kept in ~/.config/grimm/commands.tsv (name, uses left or -1 for unlimited, command). Enter is caught before
# bash reads the line; only these exact words (with a space or nothing after them) count.
_GRIMM_CMDS=${XDG_CONFIG_HOME:-$HOME/.config}/grimm/commands.tsv

_grimm_qsay() { printf '\e[35m◆\e[0m %s\n' "$*"; }
_grimm_qerr() { printf '\e[31m◆\e[0m %s\n' "$*"; return 1; }

_grimm_qfind() {  # name -> "uses<TAB>command", case-insensitive
  [ -f "$_GRIMM_CMDS" ] || return 1
  local n u c want=${1,,}
  while IFS=$'\t' read -r n u c; do
    [ "${n,,}" = "$want" ] && { printf '%s\t%s\n' "$u" "$c"; return 0; }
  done < "$_GRIMM_CMDS"
  return 1
}

_grimm_qwrite() {  # name, uses (empty: delete), command
  local dir=${_GRIMM_CMDS%/*} tmp n u c want=${1,,}
  mkdir -p "$dir"
  tmp=$(mktemp "$dir/.commands.XXXXXX") || return 1
  chmod 600 "$tmp"
  if [ -f "$_GRIMM_CMDS" ]; then
    while IFS=$'\t' read -r n u c; do
      [ "${n,,}" = "$want" ] || printf '%s\t%s\t%s\n' "$n" "$u" "$c"
    done < "$_GRIMM_CMDS" > "$tmp"
  fi
  [ -n "$2" ] && printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$tmp"
  mv -f "$tmp" "$_GRIMM_CMDS"
}

_grimm_q() {
  local line=$1 verb rest q rows
  # Enter showed the rewritten line (_grimm_q '...'): put the typed one back in its place
  printf -v q '%q' "$line"
  rows=$(( (2 + 9 + ${#q} + ${COLUMNS:-80} - 1) / ${COLUMNS:-80} ))
  printf '\e[%dA\r\e[J%s❯\e[0m %s\n' "$rows" "${_grimm_mark//[$'\001\002']/}" "$line"
  history -s -- "$line"  # history keeps what was typed (HISTIGNORE drops the _grimm_q line itself)
  verb=${line%%[[:space:]]*}; verb=${verb#,}; verb=${verb,,}
  rest=${line#"${line%%[[:space:]]*}"}; rest=${rest#"${rest%%[![:space:]]*}"}
  case $verb in
    save)
      local cmd uses=-1 name msg=Saved
      local -a words
      if [[ $rest =~ ^\"(.*)\"(.*)$ || $rest =~ ^\'(.*)\'(.*)$ ]]; then
        cmd=${BASH_REMATCH[1]}; rest=${BASH_REMATCH[2]}
      else
        _grimm_qerr 'Put the command in quotes:  ,save "ls -la" 3 mylist'; return
      fi
      cmd=${cmd#"${cmd%%[![:space:]]*}"}; cmd=${cmd%"${cmd##*[![:space:]]}"}
      [ -n "$cmd" ] || { _grimm_qerr 'That command is empty.'; return; }
      [[ $cmd == *$'\t'* ]] && { _grimm_qerr 'Commands with tabs cannot be saved.'; return; }
      if [[ ${cmd,,} =~ (password|passwd|secret|token|api[_-]?key|bearer\ |sk-[a-z0-9]|ghp_|gho_|github_pat_|akia[0-9a-z]|xox[bpa]-) ]]; then
        _grimm_qerr "Not saved: it looks like it holds a password or token (${BASH_REMATCH[1]}), and saved commands are a plain file."; return
      fi
      read -r -a words <<< "$rest"
      if [[ ${words[0]} =~ ^[0-9]+$ ]]; then
        uses=${words[0]}; words=("${words[@]:1}")
        [ "$uses" -gt 0 ] || { _grimm_qerr 'Uses must be 1 or more (leave it out for unlimited).'; return; }
      fi
      name=${words[*]}
      if [ -z "$name" ]; then  # named after the command, made unique
        name=${cmd%%[[:space:]]*}; name=${name##*/}
        local base=$name i=2
        while _grimm_qfind "$name" >/dev/null; do name=$base-$i; i=$((i + 1)); done
      fi
      _grimm_qfind "$name" >/dev/null && msg=Replaced
      _grimm_qwrite "$name" "$uses" "$cmd" || { _grimm_qerr 'Could not write the saved commands file.'; return; }
      _grimm_qsay "$msg \"$name\": $cmd  ($([ "$uses" = -1 ] && echo 'unlimited uses' || echo "$uses use$([ "$uses" = 1 ] || echo s)"))"
      ;;
    run)
      [ -n "$rest" ] || { _grimm_qerr 'Which one?  ,run <name>   (,list shows them)'; return; }
      local found uses cmd
      found=$(_grimm_qfind "$rest") || { _grimm_qerr "No saved command called \"$rest\". ,list shows them."; return; }
      uses=${found%%$'\t'*}; cmd=${found#*$'\t'}
      if [ "$uses" = 1 ]; then
        _grimm_qwrite "$rest" ''
        _grimm_qsay "$cmd   (last use: \"$rest\" is deleted)"
      elif [ "$uses" -gt 1 ] 2>/dev/null; then
        _grimm_qwrite "$rest" $((uses - 1)) "$cmd"
        _grimm_qsay "$cmd   ($((uses - 1)) use$([ $((uses - 1)) = 1 ] || echo s) left)"
      else
        _grimm_qsay "$cmd"
      fi
      eval -- "$cmd"
      ;;
    delete|del|remove)
      [ -n "$rest" ] || { _grimm_qerr 'Which one?  ,delete <name>'; return; }
      _grimm_qfind "$rest" >/dev/null || { _grimm_qerr "No saved command called \"$rest\"."; return; }
      _grimm_qwrite "$rest" '' && _grimm_qsay "Deleted \"$rest\"."
      ;;
    list|saved)
      if [ ! -s "$_GRIMM_CMDS" ]; then _grimm_qsay 'Nothing saved yet. Try:  ,save "git pull" pull'; return; fi
      local n u c
      while IFS=$'\t' read -r n u c; do
        printf '  \e[1m%-16s\e[0m \e[90m%-10s\e[0m %s\n' "$n" "$([ "$u" = -1 ] && echo '∞' || echo "$u left")" "$c"
      done < "$_GRIMM_CMDS"
      ;;
    help|'')
      printf '  \e[1m,save\e[0m "command" [uses] [name]   save it (no uses: unlimited; no name: named after the command)\n'
      printf '  \e[1m,run\e[0m name                       run it (the last use deletes it)\n'
      printf '  \e[1m,delete\e[0m name                    delete it\n'
      printf '  \e[1m,list\e[0m                           everything saved\n'
      ;;
  esac
}

_grimm_qenter() {  # bound to Enter: a ,command becomes a safe call before bash expands anything
  if [[ $READLINE_LINE =~ ^[[:space:]]*,(save|run|delete|del|remove|list|saved|help)([[:space:]]|$) ]]; then
    local q
    printf -v q '%q' "${READLINE_LINE#"${READLINE_LINE%%[![:space:]]*}"}"
    READLINE_LINE="_grimm_q $q"
    READLINE_POINT=${#READLINE_LINE}
  fi
}
if bind -x '"\C-x\C-q": _grimm_qenter' 2>/dev/null && bind '"\C-x\C-a": accept-line' 2>/dev/null; then
  bind '"\C-m": "\C-x\C-q\C-x\C-a"' 2>/dev/null  # only once both halves exist, so Enter always works
  bind '"\C-j": "\C-x\C-q\C-x\C-a"' 2>/dev/null
fi

_grimm_qcomplete() {  # Tab after ,run and ,delete: the saved names
  local n u c names=()
  [ -f "$_GRIMM_CMDS" ] && while IFS=$'\t' read -r n u c; do names+=("$n"); done < "$_GRIMM_CMDS"
  mapfile -t COMPREPLY < <(compgen -W "${names[*]}" -- "${COMP_WORDS[COMP_CWORD]}")
}
complete -F _grimm_qcomplete ,run ,delete ,del
HISTIGNORE=${HISTIGNORE:+$HISTIGNORE:}'_grimm_q *'

# ---------- the prompt
_grimm_git_dir() {  # finds .git without starting a program
  local d=$PWD
  while :; do
    [ -e "$d/.git" ] && { _grimm_git="$d/.git"; return 0; }
    [ -z "$d" ] && return 1
    d=${d%/*}
  done
}

_grimm_took() {  # 75 -> "1m 15s"
  local s=$1
  if [ "$s" -ge 3600 ]; then printf '%dh %dm' $((s / 3600)) $((s % 3600 / 60))
  elif [ "$s" -ge 60 ]; then printf '%dm %ds' $((s / 60)) $((s % 60))
  else printf '%ds' "$s"; fi
}

# a long command finished while you were in another window: say so
_grimm_notify() {
  local status=$1 took=$2 cmd=$3
  case ${cmd%% *} in vi|vim|nvim|nano|less|more|man|ssh|top|htop|btop|watch|tail|mpv|python|python3|node|bash|sh|su|sudoedit|mousepad|fzf) return ;; esac
  command -v notify-send >/dev/null || return
  if [ -n "$WINDOWID" ] && command -v xprop >/dev/null; then
    local active
    active=$(xprop -root _NET_ACTIVE_WINDOW 2>/dev/null)
    active=${active##* }
    [[ $active =~ ^0x[0-9a-fA-F]+$ && $WINDOWID =~ ^[0-9]+$ ]] && [ $((active)) -eq "$WINDOWID" ] && return
  fi
  [ ${#cmd} -gt 60 ] && cmd="${cmd:0:57}…"
  cmd=${cmd//&/"&amp;"}; cmd=${cmd//</"&lt;"}; cmd=${cmd//>/"&gt;"}  # notifications use markup
  if [ "$status" = 0 ]; then
    (notify-send -a Terminal -i utilities-terminal "Finished: $cmd" "Took $took" >/dev/null 2>&1 &)
  else
    (notify-send -a Terminal -i utilities-terminal "Failed: $cmd" "Exit code $status after $took" >/dev/null 2>&1 &)
  fi
}

# Colours are wrapped in \001..\002 so readline knows they take no space. Folder and branch names only ever
# reach PS1 as the value of a variable: bash does not expand a value again, so a name like $(...) stays text.
_grimm_c() { printf '\001\e[%sm\002' "$1"; }
_grimm_r=$(_grimm_c 0) _grimm_dirc=$(_grimm_c 1) _grimm_brc=$(_grimm_c 35) _grimm_dotc=$(_grimm_c 33) _grimm_dimc=$(_grimm_c 90)
_grimm_ok=$(_grimm_c 35) _grimm_bad=$(_grimm_c 31)

_grimm_prompt() {
  local status=$? dir=$PWD line
  history -a; history -n
  if [ -n "$_grimm_t0" ]; then
    local secs=$((EPOCHSECONDS - _grimm_t0)) took cmd
    # Grimm Terminal: the command ended, with this exit code (its tab shows ✓ or ✕)
    [ -n "$GRIMM_TERMINAL" ] && printf '\e]666;vte.shell.postexec=%d\e\\' "$status"
    if [ "$secs" -ge 2 ]; then
      took=$(_grimm_took "$secs")
      cmd=$(HISTTIMEFORMAT='' history 1); cmd=${cmd#*[0-9]  }
      [ ${#cmd} -gt 60 ] && cmd="${cmd:0:57}…"
      # the result chip under the command's output
      if [ "$status" = 0 ]; then printf '\e[32m✓\e[0m \e[90m%s · %s\e[0m\n' "$cmd" "$took"
      elif [ "$status" = 130 ]; then printf '\e[90m⏹ stopped · %s · %s\e[0m\n' "$cmd" "$took"
      else printf '\e[31m✕ exit %d\e[0m \e[90m· %s · %s\e[0m\n' "$status" "$cmd" "$took"; fi
      [ "$secs" -ge 10 ] && _grimm_notify "$status" "$took" "$cmd"
    fi
    unset _grimm_t0
  fi
  # Grimm Terminal: the folder, for the tab's name
  if [ -n "$GRIMM_TERMINAL" ]; then
    local u=${PWD//%/%25}; u=${u// /%20}; u=${u//#/%23}; u=${u//\?/%3F}
    printf '\e]7;file://%s%s\e\\' "${HOSTNAME:-localhost}" "$u"
  fi
  line=''
  [ -n "$VIRTUAL_ENV" ] && line+="$_grimm_dimc(${VIRTUAL_ENV##*/})$_grimm_r "
  case $dir in "$HOME") dir='~' ;; "$HOME"/*) dir="~${dir#"$HOME"}" ;; esac
  _grimm_title=${dir##*/}; _grimm_title=${_grimm_title:-/}
  if [ ${#dir} -gt 48 ]; then  # long paths: the last two folders
    local tail2=${dir%/*}; tail2="${tail2##*/}/${dir##*/}"
    dir="…/$tail2"
  fi
  line+="$_grimm_dirc$dir$_grimm_r"
  if _grimm_git_dir; then
    local head='' branch=''
    if [ -f "$_grimm_git" ]; then  # a worktree or submodule: .git is a file
      branch=$(git branch --show-current 2>/dev/null)
    else
      read -r head < "$_grimm_git/HEAD" 2>/dev/null
      case $head in
        'ref: refs/heads/'*) branch=${head#ref: refs/heads/} ;;
        ?*) branch=${head:0:7} ;;
      esac
    fi
    if [ -n "$branch" ]; then
      line+="  $_grimm_brc$branch$_grimm_r"
      git --no-optional-locks diff --no-ext-diff --quiet HEAD -- 2>/dev/null || [ $? = 128 ] || line+=" $_grimm_dotc●$_grimm_r"
    fi
  fi
  _grimm_line=$line
  _grimm_mark=$_grimm_ok; [ "$status" != 0 ] && _grimm_mark=$_grimm_bad
}

# PS0 is shown just before a command runs: it starts the timer (the array is never set, so it prints nothing)
PS0='${_grimm_noop[_grimm_t0=EPOCHSECONDS]}'
# Grimm Terminal: a command started (its tab shows a dot while it runs)
[ -n "$GRIMM_TERMINAL" ] && PS0+='\e]666;vte.shell.preexec!\e\\'
VIRTUAL_ENV_DISABLE_PROMPT=1
PROMPT_COMMAND="_grimm_prompt${PROMPT_COMMAND:+; $PROMPT_COMMAND}"
# the window title, an empty line, the info line, then the ❯ line
PS1='\[\e]0;${_grimm_title}\a\]\n${_grimm_line}\n${_grimm_mark}❯\[\e[0m\] '
