import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/api/app', () => ({
  preferences: vi.fn(),
  setPreferences: vi.fn(),
  networkInterfaces: vi.fn(async () => [{ name: 'Ethernet', value: 'eth0' }]),
  networkInterfaceAddresses: vi.fn(async () => ['192.168.1.2']),
  directoryContent: vi.fn(async () => []),
  sendTestEmail: vi.fn(async () => 'Ok.'),
  buildInfo: vi.fn(async () => ({ qt: '6.8', libtorrent: '2.1.0.0', boost: '1.86', openssl: '3.4', zlib: '1.3', bitness: 64, platform: 'linux' })),
}))

vi.mock('~/pages/settings/apikey', async (actual) => ({
  ...(await actual<typeof import('~/pages/settings/apikey')>()),
  rotateApiKey: vi.fn(async () => 'qbt_0123456789abcdefghijklmnopqrstuv'),
  deleteApiKey: vi.fn(async () => ''),
}))

import * as appApi from '~/api/app'
import { ApiError } from '~/api/http'
import type { Preferences } from '~/api/types'
import * as keyApi from '~/pages/settings/apikey'
import SettingsPage from '~/pages/settings/SettingsPage'
import { loadQbPrefs, qbPrefs } from '~/state/qbprefs'
import { confirmLeave, parseHash } from '~/state/router'

const BASE: Preferences = {
  save_path: '/downloads',
  temp_path_enabled: false,
  temp_path: '/downloads/incomplete',
  export_dir: '',
  export_dir_fin: '',
  torrent_content_layout: 'Original',
  add_stopped_enabled: false,
  auto_tmm_enabled: false,
  listen_port: 6881,
  upnp: true,
  max_connec: 500,
  max_connec_per_torrent: 100,
  max_uploads: -1,
  max_uploads_per_torrent: -1,
  dl_limit: 0,
  up_limit: 0,
  web_ui_username: 'admin',
  web_ui_port: 8080,
  use_https: false,
  alternative_webui_enabled: false,
  alternative_webui_path: '',
  scan_dirs: { '/watch': 0 },
}

let server: Preferences
const setPrefs = vi.mocked(appApi.setPreferences)

beforeEach(() => {
  server = structuredClone(BASE)
  history.replaceState(null, '', '#/settings/downloads')
  vi.mocked(appApi.preferences).mockImplementation(async () => structuredClone(server))
  vi.mocked(appApi.directoryContent).mockReset()
  vi.mocked(appApi.directoryContent).mockResolvedValue([])
  vi.mocked(keyApi.rotateApiKey).mockClear()
  vi.mocked(keyApi.deleteApiKey).mockClear()
  setPrefs.mockReset()
  setPrefs.mockImplementation(async (changed) => {
    const { web_ui_password: _pw, ...rest } = changed
    Object.assign(server, rest)
    return 'Ok.'
  })
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

const page = (sub = 'downloads') => {
  const [s, setS] = createSignal(sub)
  render(() => <SettingsPage sub={s()} />)
  return setS
}

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement

describe('SettingsPage', () => {
  it('opens 下载 for an empty or unknown group and replaces the address', async () => {
    history.replaceState(null, '', '#/settings')
    page('')
    expect(await screen.findByRole('heading', { name: '设置 · 下载' })).toBeTruthy()
    expect(location.hash).toBe('#/settings/downloads')
  })

  it('shows only the settings the server has', async () => {
    page()
    expect(await screen.findByLabelText('默认保存路径')).toBeTruthy()
    expect(screen.queryByText('将不下载的文件放在 .unwanted 文件夹中')).toBeNull()
    expect(screen.getByText('/watch')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '下载完成时发送电子邮件通知' })).toBeNull()
  })

  it('saves only the changed keys and reloads them', async () => {
    page()
    const box = await screen.findByLabelText('默认保存路径')
    const save = screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.input(box, { target: { value: '/data' } })
    expect(screen.getByText('1 项更改未保存')).toBeTruthy()
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ save_path: '/data' }))
    await waitFor(() => expect(save.disabled).toBe(true))
    expect(input('默认保存路径').value).toBe('/data')
    expect(screen.queryByText('1 项更改未保存')).toBeNull()
  })

  it('undoes edits', async () => {
    page()
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/elsewhere' } })
    fireEvent.click(screen.getByRole('button', { name: '撤销更改' }))
    expect(input('默认保存路径').value).toBe('/downloads')
    expect((screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('enables a field when its switch is turned on', async () => {
    page()
    const temp = (await screen.findByLabelText('未完成种子的保存路径')) as HTMLInputElement
    expect(temp.disabled).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: '未完成的种子保存到其他目录' }))
    expect(temp.disabled).toBe(false)
  })

  it('keeps edits across groups and marks the groups that have them', async () => {
    const go = page()
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/data' } })
    go('speed')
    const up = (await screen.findAllByLabelText('上传'))[0]!
    fireEvent.input(up, { target: { value: '100' } })
    expect(screen.getByText('2 项更改未保存')).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: '设置分组' })
    expect(nav.querySelectorAll('.st-dot').length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ save_path: '/data', up_limit: 102400 }))
  })

  it('refuses invalid values with a message per field', async () => {
    page('connection')
    const port = await screen.findByLabelText('传入连接端口')
    fireEvent.input(port, { target: { value: '99999' } })
    expect(screen.getByText('请输入 0 到 65535 之间的数')).toBeTruthy()
    expect(port.getAttribute('aria-invalid')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    expect(await screen.findByText('有 1 项设置需要修正')).toBeTruthy()
    expect(setPrefs).not.toHaveBeenCalled()
  })

  it('turns a connection limit on and off with its switch', async () => {
    page('connection')
    const sw = await screen.findByRole('switch', { name: '全局最大上传窗口数' })
    const box = screen.getByRole('textbox', { name: '全局最大上传窗口数' }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    fireEvent.click(sw)
    fireEvent.input(box, { target: { value: '8' } })
    fireEvent.click(screen.getByRole('switch', { name: '全局最大连接数' }))
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ max_connec: -1, max_uploads: 8 }))
  })

  it('sends the WebUI password only when typed', async () => {
    page('webui')
    const pw = await screen.findByLabelText('新密码')
    expect(pw.getAttribute('type')).toBe('password')
    fireEvent.input(pw, { target: { value: 'abc' } })
    expect(screen.getByText('至少需要 6 个字符')).toBeTruthy()
    fireEvent.input(pw, { target: { value: 'secret12' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ web_ui_password: 'secret12' }))
    await waitFor(() => expect(input('新密码').value).toBe(''))
  })

  it('leaves out a secret the server does not send back unless one is typed', async () => {
    Object.assign(server, { proxy_type: 'SOCKS5', proxy_ip: 'proxy.lan', proxy_port: 1080, proxy_auth_enabled: true, proxy_username: 'u' })
    page('connection')
    const pw = (await screen.findByLabelText('密码')) as HTMLInputElement
    expect(pw.value).toBe('')
    expect(pw.placeholder).toBe('留空则保持不变')
    expect(pw.getAttribute('autocomplete')).toBe('new-password')
    fireEvent.input(input('用户名'), { target: { value: 'me' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ proxy_username: 'me' }))
  })

  it('asks before switching the alternative WebUI', async () => {
    page('webui')
    fireEvent.click(await screen.findByRole('switch', { name: '使用备用 WebUI' }))
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    // The path is required once it is on.
    expect(await screen.findByText('此项不能为空')).toBeTruthy()
    fireEvent.input(input('文件位置'), { target: { value: '/opt/vuetorrent' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    fireEvent.click(await screen.findByRole('button', { name: '继续保存' }))
    await waitFor(() =>
      expect(setPrefs).toHaveBeenCalledWith({ alternative_webui_enabled: true, alternative_webui_path: '/opt/vuetorrent' }),
    )
  })

  it('takes a port change whose answer was cut off as saved, leaving the form clean', async () => {
    setPrefs.mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    page('webui')
    fireEvent.input(await screen.findByLabelText('端口'), { target: { value: '9090' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    fireEvent.click(await screen.findByRole('button', { name: '继续保存' }))
    await waitFor(() => expect((screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement).disabled).toBe(true))
    expect(input('端口').value).toBe('9090')
    // Not talking to qBittorrent directly here (jsdom's page is on port 80): the proxy needs the change as well.
    expect(await screen.findByText(/反向代理/)).toBeTruthy()
    expect(await confirmLeave(parseHash('#/'))).toBe(true)
  })

  it('shows the server error when saving fails', async () => {
    setPrefs.mockRejectedValueOnce(new ApiError(400, 'Bad JSON'))
    page()
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/data' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    expect(await screen.findByText('保存失败：Bad JSON')).toBeTruthy()
    expect(screen.getByText('1 项更改未保存')).toBeTruthy()
  })

  it('words a failed save without the page a proxy sent', async () => {
    setPrefs.mockRejectedValueOnce(new ApiError(502, '<html><body>Bad Gateway</body></html>'))
    page()
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/data' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    expect(await screen.findByText('保存失败：请求失败（HTTP 502）')).toBeTruthy()
    expect(screen.queryByText(/<html>/)).toBeNull()
  })

  it('keeps its baseline when another part reloads the preferences', async () => {
    const go = page()
    const save = (await screen.findByRole('button', { name: '保存更改' })) as HTMLButtonElement
    // The global speed-limit dialog: it sets a limit and reloads the shared preferences while this page is open.
    server.dl_limit = 512000
    await loadQbPrefs(true)
    expect(qbPrefs()?.dl_limit).toBe(512000)
    expect(save.disabled).toBe(true)
    fireEvent.input(input('默认保存路径'), { target: { value: '/data' } })
    go('speed')
    const dl = (await screen.findAllByLabelText('下载'))[0] as HTMLInputElement
    expect(dl.value).toBe('0')
    expect(screen.getByText('1 项更改未保存')).toBeTruthy()
    fireEvent.click(save)
    // Only the edit: the limit the dialog set is not put back to what the form was loaded with.
    await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ save_path: '/data' }))
    expect(setPrefs).toHaveBeenCalledTimes(1)
    // Read back after saving: the form now has the dialog's limit too.
    await waitFor(() => expect(((screen.getAllByLabelText('下载')[0]) as HTMLInputElement).value).toBe('500'))
    expect(save.disabled).toBe(true)
  })

  it('links help and errors to switches and selects', async () => {
    Object.assign(server, { merge_trackers: false })
    page()
    const sw = await screen.findByRole('switch', { name: '添加重复种子时合并跟踪器' })
    const help = (el: HTMLElement) =>
      (el.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
    expect(help(sw)).toContain('合并到已有的种子')
    expect(help(screen.getByLabelText('默认种子管理模式'))).toContain('种子的保存路径由其分类决定')
    cleanup()
    Object.assign(server, { scheduler_enabled: true, schedule_from_hour: 8, schedule_from_min: 0, schedule_to_hour: 20, schedule_to_min: 0, scheduler_days: 0 })
    page('speed')
    const hours = await screen.findAllByLabelText('小时')
    expect(hours[1]!.getAttribute('aria-invalid')).toBeNull()
    fireEvent.change(hours[1]!, { target: { value: '08' } })
    expect(screen.getByText('开始时间和结束时间不能相同')).toBeTruthy()
    expect(hours[1]!.getAttribute('aria-invalid')).toBe('true')
    expect(hours[0]!.getAttribute('aria-invalid')).toBeNull()
  })

  it('completes paths from the server: folders, or files for a certificate', async () => {
    Object.assign(server, { use_https: true, web_ui_https_cert_path: '/etc/ssl/qbt.crt', web_ui_https_key_path: '/etc/ssl/qbt.key' })
    vi.mocked(appApi.directoryContent).mockResolvedValue(['/data/movies', '/data/music'])
    const go = page()
    const box = await screen.findByLabelText('默认保存路径')
    box.focus()
    fireEvent.input(box, { target: { value: '/data/mo' } })
    await waitFor(() => expect(appApi.directoryContent).toHaveBeenCalledWith('/data/', 'dirs'))
    fireEvent.click(await screen.findByRole('option', { name: '/data/movies/' }))
    expect(input('默认保存路径').value).toBe('/data/movies/')
    go('webui')
    const cert = await screen.findByLabelText('证书')
    cert.focus()
    fireEvent.input(cert, { target: { value: '/etc/ssl/q' } })
    await waitFor(() => expect(appApi.directoryContent).toHaveBeenCalledWith('/etc/ssl/', 'files'))
  })

  it('asks before leaving with unsaved changes', async () => {
    page()
    const torrents = parseHash('#/')
    expect(await confirmLeave(torrents)).toBe(true)
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/data' } })
    const leaving = confirmLeave(torrents)
    expect(await screen.findByText('放弃未保存的更改？')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '放弃更改' }))
    expect(await leaving).toBe(true)
    // Cancelled: the page stays.
    const staying = confirmLeave(parseHash('#/log'))
    fireEvent.click(await screen.findByRole('button', { name: '取消' }))
    expect(await staying).toBe(false)
  })

  it('lets moves that stay on the settings page pass without asking', async () => {
    page()
    fireEvent.input(await screen.findByLabelText('默认保存路径'), { target: { value: '/data' } })
    // Another group (side list, phone select, Back / Forward) and the 设置 tab itself.
    expect(await confirmLeave(parseHash('#/settings/speed'))).toBe(true)
    expect(await confirmLeave(parseHash('#/settings'))).toBe(true)
    expect(screen.queryByText('放弃未保存的更改？')).toBeNull()
  })

  it('drops the guard once the edits are undone by hand', async () => {
    page()
    const box = await screen.findByLabelText('默认保存路径')
    fireEvent.input(box, { target: { value: '/data' } })
    fireEvent.input(box, { target: { value: '/downloads ' } })
    expect((screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement).disabled).toBe(true)
    expect(await confirmLeave(parseHash('#/'))).toBe(true)
    expect(screen.queryByText('放弃未保存的更改？')).toBeNull()
  })

  it('lists the network interfaces and the chosen one\'s addresses', async () => {
    Object.assign(server, { current_network_interface: '', current_interface_address: '', current_interface_name: '' })
    page('advanced')
    const iface = (await screen.findByLabelText('网络接口')) as HTMLSelectElement
    await waitFor(() => expect([...iface.options].map((o) => o.textContent)).toEqual(['任意网络接口', 'Ethernet']))
    fireEvent.change(iface, { target: { value: 'eth0' } })
    await waitFor(() => expect(appApi.networkInterfaceAddresses).toHaveBeenLastCalledWith('eth0'))
    const addr = screen.getByLabelText('绑定的 IP 地址') as HTMLSelectElement
    await waitFor(() => expect([...addr.options].map((o) => o.value)).toEqual(['', '0.0.0.0', '::', '192.168.1.2']))
    fireEvent.change(addr, { target: { value: '192.168.1.2' } })
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() =>
      expect(setPrefs).toHaveBeenCalledWith({ current_network_interface: 'eth0', current_interface_address: '192.168.1.2' }),
    )
  })

  it('offers a retry when the settings cannot be loaded', async () => {
    vi.mocked(appApi.preferences).mockRejectedValueOnce(new ApiError(0, 'Failed to fetch'))
    page()
    expect(await screen.findByText('无法读取 qBittorrent 的设置')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('无法连接到 qBittorrent')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByLabelText('默认保存路径')).toBeTruthy()
  })

  it('says so when the answer is not what qBittorrent sends', async () => {
    vi.mocked(appApi.preferences).mockRejectedValueOnce(new ApiError(200, 'bad_json'))
    page()
    expect(await screen.findByText('qBittorrent 返回了无法识别的内容')).toBeTruthy()
    expect(screen.queryByText(/bad_json/)).toBeNull()
  })

  describe('on qBittorrent 5.3 (Web API 2.16.2)', () => {
    /** What 5.3 sends instead of BASE's 5.0 keys: export dirs and use_subcategories are gone, backups are new. */
    const on53 = () => {
      delete server.export_dir
      delete server.export_dir_fin
      Object.assign(server, {
        torrent_files_backup_enabled: false,
        torrent_files_backup_dir: 'backup',
        torrent_files_finished_backup_dir_enabled: false,
        torrent_files_finished_backup_dir: 'backup',
        remove_torrent_file_backup: false,
        max_ratio_enabled: false,
        max_ratio: -1,
        max_seeding_time_enabled: false,
        max_seeding_time: -1,
        max_inactive_seeding_time_enabled: false,
        max_inactive_seeding_time: -1,
        share_limits_mode: 'MatchAny',
        max_ratio_act: 0,
        web_ui_api_key: '',
        webtorrent_stun_server: 'stun.l.google.com:19302',
        enable_multi_connections_from_same_peer_id: false,
        memory_working_set_limit: 512,
        resolve_peer_countries: true,
      })
    }

    it('turns a seeding limit on with its value, though the number was not touched', async () => {
      on53()
      page('bittorrent')
      const sw = await screen.findByRole('switch', { name: '分享率达到' })
      expect((screen.getByRole('textbox', { name: '分享率达到' }) as HTMLInputElement).value).toBe('1')
      fireEvent.click(sw)
      fireEvent.change(screen.getByLabelText('触发条件'), { target: { value: 'MatchAll' } })
      fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
      // Without max_ratio, 5.3 would leave the limit off (and 5.0 would set it to 0).
      await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ max_ratio_enabled: true, max_ratio: 1, share_limits_mode: 'MatchAll' }))
    })

    it('shows the .torrent backups instead of the export folders', async () => {
      on53()
      page()
      expect(await screen.findByRole('heading', { name: '备份 .torrent 文件' })).toBeTruthy()
      expect(screen.queryByText('复制 .torrent 文件到')).toBeNull()
      const dir = screen.getByLabelText('备份文件夹') as HTMLInputElement
      expect(dir.disabled).toBe(true)
      fireEvent.click(screen.getByRole('switch', { name: '保存 .torrent 文件的备份' }))
      fireEvent.input(dir, { target: { value: '/srv/torrents' } })
      fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
      await waitFor(() => expect(setPrefs).toHaveBeenCalledWith({ torrent_files_backup_enabled: true, torrent_files_backup_dir: '/srv/torrents' }))
    })

    it('hides what the server’s libtorrent and platform cannot use', async () => {
      on53()
      vi.mocked(appApi.buildInfo).mockResolvedValueOnce({ qt: '6.8', libtorrent: '2.0.11.0', boost: '1.86', openssl: '3.4', zlib: '1.3', bitness: 64, platform: 'linux' })
      page('advanced')
      expect(await screen.findByRole('switch', { name: '解析用户所在的国家或地区' })).toBeTruthy()
      expect(screen.queryByLabelText('WebTorrent NAT 穿透使用的 STUN 服务器')).toBeNull()
      expect(screen.queryByText('允许来自同一 Peer ID 的多个连接')).toBeNull()
      expect(screen.queryByLabelText('物理内存使用上限')).toBeNull()
    })

    it('shows the 5.3 libtorrent settings on a libtorrent 2.1 build', async () => {
      on53()
      page('advanced')
      expect(await screen.findByLabelText('WebTorrent NAT 穿透使用的 STUN 服务器')).toBeTruthy()
      expect(screen.getByRole('switch', { name: '允许来自同一 Peer ID 的多个连接' })).toBeTruthy()
      // Linux: qBittorrent cannot hold its memory to a limit there.
      expect(screen.queryByLabelText('物理内存使用上限')).toBeNull()
    })

    it('generates, copies and deletes the API key at once, after asking', async () => {
      on53()
      page('webui')
      const box = (await screen.findByRole('textbox', { name: 'API 密钥' })) as HTMLInputElement
      expect(box.value).toBe('')
      expect((screen.getByRole('button', { name: '删除 API 密钥' }) as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: '生成 API 密钥' }))
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '生成 API 密钥' }))
      await waitFor(() => expect(keyApi.rotateApiKey).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(box.value).toBe(`qbt_${'•'.repeat(26)}qrstuv`))
      // Not a preference: nothing to save.
      expect((screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement).disabled).toBe(true)
      expect(setPrefs).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: '删除 API 密钥' }))
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '删除 API 密钥' }))
      await waitFor(() => expect(keyApi.deleteApiKey).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(box.value).toBe(''))
    })

    it('has no API key card before 5.2', async () => {
      page('webui')
      await screen.findByLabelText('端口')
      expect(screen.queryByRole('heading', { name: 'API 密钥' })).toBeNull()
    })
  })
})
