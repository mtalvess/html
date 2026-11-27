# MXQ OS - Procura na rede local aparelhos com ADB por rede (porta 5555).
# Somente leitura: apenas tenta abrir uma conexao TCP em cada endereco da rede.
# Imprime um IP por linha.
$ErrorActionPreference = 'SilentlyContinue'
$found = @()
$locals = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
    Select-Object -ExpandProperty IPAddress

foreach ($l in $locals) {
    $base = (($l -split '\.')[0..2]) -join '.'
    $jobs = @()
    foreach ($i in 1..254) {
        $ip = "$base.$i"
        if ($ip -eq $l) { continue }
        $c = New-Object System.Net.Sockets.TcpClient
        $jobs += [pscustomobject]@{ Ip = $ip; Client = $c; Task = $c.ConnectAsync($ip, 5555) }
    }
    Start-Sleep -Milliseconds 3000
    foreach ($j in $jobs) {
        if ($j.Task.Status -eq 'RanToCompletion' -and $j.Client.Connected) { $found += $j.Ip }
        $j.Client.Close()
    }
}
$found | Select-Object -Unique
