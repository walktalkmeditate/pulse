class Pulse < Formula
  desc "Meditation recorder for the Polar H10: every sit leaves a seal"
  homepage "https://pulse.pilgrimapp.org"
  version "${VERSION}"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-aarch64-apple-darwin.tar.gz"
      sha256 "${SHA256_MAC_ARM}"
    end
    on_intel do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-x86_64-apple-darwin.tar.gz"
      sha256 "${SHA256_MAC_X86}"
    end
  end

  on_linux do
    on_intel do
      url "https://github.com/walktalkmeditate/pulse/releases/download/${TAG}/pulse-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "${SHA256_LINUX_X86}"
    end
  end

  def install
    bin.install "pulse"
  end

  test do
    assert_match "pulse #{version}", shell_output("#{bin}/pulse --version")
  end
end
