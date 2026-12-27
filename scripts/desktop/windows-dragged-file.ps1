# A small window to drag a file from, like a folder in Explorer. Used by scripts/desktop-functions-test.mjs.
param([Parameter(Mandatory)][string[]]$Files, [int]$X = 0, [int]$Y = 0)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = New-Object System.Windows.Forms.Form -Property @{ Text = 'NamatDragSource'; TopMost = $true; StartPosition = 'Manual'; Location = "$X,$Y"; Size = '160,120' }
$form.Add_MouseDown({
  $data = New-Object System.Windows.Forms.DataObject
  $list = New-Object System.Collections.Specialized.StringCollection
  $Files | ForEach-Object { [void]$list.Add($_) }
  $data.SetFileDropList($list)
  $effect = $form.DoDragDrop($data, [System.Windows.Forms.DragDropEffects]::Copy)
  Write-Host "      the drag ended: $effect"
  $form.Close()
})
[void]$form.ShowDialog()
