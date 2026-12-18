# El cerebro en el PC: trae el vault de Obsidian que genera jacobo (~/cerebro/vault) a
# C:\Users\<usuario>\Cerebro, FUERA de OneDrive (un vault que se rehace entero cada pasada
# no debe estar en otra sincronización). Lo lanza la tarea programada «Cerebro de jacobo»
# cada dos horas; a mano: powershell -File cerebro_al_pc.ps1. Ver docs/VIDA.md, «El cerebro».
#
# - Pasa por caja: el ssh directo a jacobo por Tailscale pide la comprobación en el navegador.
# - Espejo con robocopy, salvo `.obsidian` (los ajustes de Obsidian, solo se copian la primera
#   vez, con los colores del grafo) y `Mías` (las notas que escriba él, que nunca se tocan).
param([string]$Destino = (Join-Path $env:USERPROFILE "Cerebro"))
$ErrorActionPreference = "Stop"
# Sin acentos en el código: PowerShell 5.1 lee un .ps1 sin BOM como ANSI.
$Mias = "M" + [char]0x00ED + "as"
$tmp = Join-Path $env:TEMP ("cerebro-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory $tmp | Out-Null
try {
    $tgz = Join-Path $tmp "vault.tgz"
    # cmd para la redirección: la de PowerShell 5.1 estropea los binarios
    cmd /c "ssh -o BatchMode=yes -o ConnectTimeout=15 caja `"ssh jacobo 'tar czf - -C cerebro vault'`" > `"$tgz`""
    if ($LASTEXITCODE -ne 0 -or (Get-Item $tgz).Length -lt 1000) { throw "No ha llegado el vault de jacobo." }
    tar -xzf $tgz -C $tmp
    if (-not (Test-Path (Join-Path $tmp "vault\Inicio.md"))) { throw "El vault llegado no tiene Inicio.md." }
    $primera = -not (Test-Path (Join-Path $Destino ".obsidian"))
    robocopy (Join-Path $tmp "vault") $Destino /MIR /XD .obsidian $Mias /R:1 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy ha fallado ($LASTEXITCODE)." }
    if ($primera) { Copy-Item -Recurse (Join-Path $tmp "vault\.obsidian") $Destino }
    New-Item -ItemType Directory -Force (Join-Path $Destino $Mias) | Out-Null
    $n = (Get-ChildItem $Destino -Recurse -Filter *.md | Measure-Object).Count
    "Cerebro al dia: $n notas en $Destino"
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
exit 0
