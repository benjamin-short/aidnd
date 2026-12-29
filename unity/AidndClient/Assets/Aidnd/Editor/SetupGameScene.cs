using Aidnd.Client.Game;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Aidnd.Client.EditorTools
{
    /// <summary>Builds the AidndGame scene: one GameObject carrying
    /// PlayController (which creates camera, playfield and HUD in Awake).
    /// Menu: Aidnd → Set up game scene.</summary>
    public static class SetupGameScene
    {
        [MenuItem("Aidnd/Set up game scene")]
        public static void Setup()
        {
            var scene = SceneManager.GetActiveScene();
            if (!scene.isLoaded || scene.path.Contains("SampleScene"))
            {
                scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            }

            // Remove any previous root game object.
            var existing = GameObject.Find("AidndGame");
            if (existing != null) Object.DestroyImmediate(existing);

            var go = new GameObject("AidndGame");
            go.AddComponent<PlayController>();

            EditorSceneManager.MarkSceneDirty(scene);
            string path = "Assets/Aidnd/Scenes/AidndGame.unity";
            System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(path));
            EditorSceneManager.SaveScene(scene, path);

            // First scene in build settings so play/build starts here.
            var settings = EditorBuildSettings.scenes;
            var entry = new EditorBuildSettingsScene(path, true);
            bool found = false;
            for (int i = 0; i < settings.Length; i++)
                if (settings[i].path == path) { settings[i] = entry; found = true; break; }
            if (!found)
            {
                var list = new System.Collections.Generic.List<EditorBuildSettingsScene>(settings);
                list.Insert(0, entry);
                settings = list.ToArray();
            }
            EditorBuildSettings.scenes = settings;

            Debug.Log($"Aidnd: game scene saved to {path}");
        }
    }
}