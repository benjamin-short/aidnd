using UnityEngine;

namespace Aidnd.Client.Game
{
    /// <summary>Runtime-generated placeholder sprites — one white square, one
    /// white circle, tinted per use. The web client draws procedural canvas art
    /// today; the §6 art export pass will replace these with real sprites
    /// without touching the controller code.</summary>
    public static class SpriteFactory
    {
        public static Sprite Square { get; private set; }
        public static Sprite Circle { get; private set; }

        public static void EnsureCreated()
        {
            if (Square != null) return;
            Square = MakeSquare();
            Circle = MakeCircle();
        }

        private static Sprite MakeSquare()
        {
            var tex = new Texture2D(4, 4, TextureFormat.RGBA32, false)
            {
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
            };
            var pixels = new Color32[16];
            for (int i = 0; i < 16; i++) pixels[i] = new Color32(255, 255, 255, 255);
            tex.SetPixels32(pixels);
            tex.Apply();
            // Pivot at center; 4x4 texels across the full quad.
            return Sprite.Create(tex, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f), 4f);
        }

        private static Sprite MakeCircle()
        {
            const int Size = 32;
            var tex = new Texture2D(Size, Size, TextureFormat.RGBA32, false)
            {
                filterMode = FilterMode.Bilinear,
                wrapMode = TextureWrapMode.Clamp,
            };
            var pixels = new Color32[Size * Size];
            float c = (Size - 1) / 2f, r = Size / 2f;
            for (int y = 0; y < Size; y++)
            for (int x = 0; x < Size; x++)
            {
                float dx = x - c, dy = y - c;
                float d = Mathf.Sqrt(dx * dx + dy * dy);
                // 1px antialiased edge
                byte a = (byte)Mathf.Clamp((r - d) * 255f, 0, 255);
                pixels[y * Size + x] = new Color32(255, 255, 255, a);
            }
            tex.SetPixels32(pixels);
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, Size, Size), new Vector2(0.5f, 0.5f), Size);
        }

        /// <summary>#RRGGBB (as in scene JSON colors) → linear Color.</summary>
        public static Color ToColor(string hex, Color fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            try { return ColorHex(hex); }
            catch (System.FormatException) { return fallback; }
        }

        public static Color ColorHex(string hex)
        {
            hex = hex.StartsWith("#") ? hex.Substring(1) : hex;
            if (hex.Length == 3)
            {
                hex = $"{hex[0]}{hex[0]}{hex[1]}{hex[1]}{hex[2]}{hex[2]}";
            }
            byte r = System.Convert.ToByte(hex.Substring(0, 2), 16);
            byte g = System.Convert.ToByte(hex.Substring(2, 2), 16);
            byte b = System.Convert.ToByte(hex.Substring(4, 2), 16);
            return Util.UnpackRGB(r, g, b);
        }

        /// <summary>ColorHex with a fallback for null/invalid input.</summary>
        public static Color ColorHex(string hex, Color fallback)
        {
            if (string.IsNullOrEmpty(hex)) return fallback;
            try { return ColorHex(hex); }
            catch (System.FormatException) { return fallback; }
        }
    }

    /// <summary>sRGB bytes → Color the way the web canvas fills do.</summary>
    public static class Util
    {
        public static Color UnpackRGB(byte r, byte g, byte b) =>
            new Color(r / 255f, g / 255f, b / 255f, 1f);
    }
}