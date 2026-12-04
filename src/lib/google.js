let loading;

export function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(() => { script.remove(); loading = null; reject(new Error("Google chưa phản hồi. Vui lòng tải lại trang.")); }, 15000);
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = () => { clearTimeout(timer); resolve(window.google); };
      script.onerror = () => { clearTimeout(timer); script.remove(); loading = null; reject(new Error("Không tải được đăng nhập Google. Vui lòng kiểm tra kết nối.")); };
      document.head.appendChild(script);
    });
  }
  return loading;
}
