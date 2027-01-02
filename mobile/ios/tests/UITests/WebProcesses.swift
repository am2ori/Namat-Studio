import Darwin

/// The processes of a simulator are processes of the Mac, so a test can end one as the system would.
enum WebProcesses {
    static func killAll() -> Int {
        var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_ALL]
        var size = 0
        guard sysctl(&name, 3, nil, &size, nil, 0) == 0 else { return 0 }
        var list = [kinfo_proc](repeating: kinfo_proc(), count: size / MemoryLayout<kinfo_proc>.stride + 32)
        size = list.count * MemoryLayout<kinfo_proc>.stride
        guard sysctl(&name, 3, &list, &size, nil, 0) == 0 else { return 0 }
        var killed = 0
        for process in list.prefix(size / MemoryLayout<kinfo_proc>.stride) {
            let command = withUnsafeBytes(of: process.kp_proc.p_comm) {
                String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self)
            }
            // The name is cut after 16 characters: "com.apple.WebKit".
            if command.hasPrefix("com.apple.WebKit") && isWebContent(process.kp_proc.p_pid)
                && kill(process.kp_proc.p_pid, SIGKILL) == 0 {
                killed += 1
            }
        }
        return killed
    }

    private static func isWebContent(_ pid: pid_t) -> Bool {
        var name: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
        var size = 0
        guard sysctl(&name, 3, nil, &size, nil, 0) == 0 else { return false }
        var bytes = [UInt8](repeating: 0, count: size)
        guard sysctl(&name, 3, &bytes, &size, nil, 0) == 0 else { return false }
        return String(decoding: bytes, as: UTF8.self).contains("com.apple.WebKit.WebContent")
    }
}
